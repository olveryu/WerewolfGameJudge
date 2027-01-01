import { useEffect, useState } from 'react';
import { z } from 'zod';

import { Disclosure } from '@/components/Disclosure';
import { Select } from '@/components/Select';
import { TextField } from '@/components/TextField';

import { GalleryPng } from './Gallery';
import { PreviewKey } from './Workbench';

const runs = z.array(
  z.object({
    id: z.number(),
    attempt: z.number(),
    title: z.string(),
    head: z.string(),
    event: z.string(),
  }),
);
const labels = { difference: '差异', new: '新增', match: '匹配' };
const row = z.object({
  name: z.string(),
  outcome: z.enum(['difference', 'new', 'match']),
  state: z
    .object({
      group: z.string(),
      scene: z.string(),
      actor: z.string(),
      width: z.number(),
      height: z.number(),
      recipe: z.string(),
      seat: z.number().nullable(),
    })
    .nullable(),
});
const report = z.object({
  version: z.number(),
  event: z.string(),
  conclusion: z.string(),
  artifact: z.string(),
  index: z.object({
    source: z.object({
      run: z.number(),
      head: z.string(),
      checkout: z.string(),
      environmentDigest: z.string(),
    }),
    attempt: z.number(),
    observedAt: z.string(),
    counts: z.object({ difference: z.number(), new: z.number(), match: z.number() }),
    coverage: z.object({
      scope: z.string(),
      excluded: z.array(z.string()),
      images: z.record(
        z.string(),
        z.object({ project: z.string(), file: z.string(), region: z.string().nullable() }),
      ),
    }),
    rows: z.array(row),
  }),
});
const images = z.object({
  candidate: z.string(),
  baseline: z.string().optional(),
  diff: z.string().optional(),
});
const repository = 'https://github.com/olveryu/WerewolfGameJudge/actions/runs/';

function useReviewData<T>(path: string, schema: z.ZodType<T>): { data?: T; error?: string } {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(`/preview/ci/${path}`, { signal: controller.signal });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(z.object({ message: z.string() }).parse(body).message);
      setResult({ path, data: schema.parse(body) });
    }
    void load().catch((error: unknown) => {
      if (!controller.signal.aborted)
        setResult({
          path,
          error:
            error instanceof Error && !(error instanceof z.ZodError)
              ? error.message
              : '无法解析 CI 数据，请检查服务端版本。',
        });
    });
    return () => controller.abort();
  }, [path, schema]);
  return result?.path === path ? result : {};
}

function Pictures({ path, name }: { path: string; name: string }) {
  const { data, error } = useReviewData(path, images);
  const [original, setOriginal] = useState(false);
  const [failed, setFailed] = useState(false);
  if (error || failed) return <p role="alert">{error ?? 'PNG 无法显示，请核对 CI 产物。'}</p>;
  if (!data) return <p role="status">正在读取正式 PNG，首次加载可能需要下载候选包…</p>;
  function picture(label: string, bytes: string) {
    return (
      <figure>
        <figcaption>{label}</figcaption>
        <GalleryPng
          src={`data:image/png;base64,${bytes}`}
          alt={`${label} · ${name}`}
          onError={() => setFailed(true)}
        />
      </figure>
    );
  }
  return (
    <>
      <PreviewKey aria-pressed={original} onClick={() => setOriginal(!original)}>
        {original ? '适合窗口' : '原始大小'}
      </PreviewKey>
      <div className="review-pictures" data-original={original}>
        {data.baseline ? picture('旧基线', data.baseline) : <p>新增，无旧基线</p>}
        {picture('新候选', data.candidate)}
        {data.diff && (
          <Disclosure variant="plain" label="查看差异图">
            {picture('像素差异', data.diff)}
          </Disclosure>
        )}
      </div>
    </>
  );
}

function Results({ data }: { data: z.infer<typeof report> }) {
  const { source, attempt, coverage, counts, rows, observedAt } = data.index;
  const [filter, setFilter] = useState(counts.difference || counts.new ? 'changes' : 'all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const visible = rows.filter(({ name, outcome, state }) => {
    if (filter === 'changes' && outcome === 'match') return false;
    const image = coverage.images[name];
    return [
      name,
      image?.project,
      image?.file,
      state?.group,
      state?.scene,
      state?.actor,
      state?.recipe,
    ]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  });
  const current = visible.find(({ name }) => name === selected) ?? visible[0];
  const image = current && coverage.images[current.name];
  const state = current?.state;
  return (
    <>
      <div className="preview-controls">
        <a href={`${repository}${source.run}/attempts/${attempt}`} target="_blank" rel="noreferrer">
          #{source.run} · 第 {attempt} 次
        </a>
        <strong>Linux · {source.checkout.slice(0, 10)}</strong>
        <span>
          {coverage.scope} · 差异 {counts.difference} · 新增 {counts.new} · 匹配 {counts.match} ·
          未选 {coverage.excluded.length}
        </span>
        <Disclosure variant="plain" label="来源与版本">
          GitHub Actions · {data.event} · {data.conclusion} · {observedAt}
          <br />
          Head：{source.head}
          <br />
          实际检出：{source.checkout}
          <br />
          环境摘要：{source.environmentDigest}
          <br />
          visual-review-index-{attempt}（产物 {data.version}） · {data.artifact} · 差异来自
          visual-diff-review
        </Disclosure>
      </div>
      <div className="review-workspace">
        <aside>
          <div className="preview-controls">
            <PreviewKey aria-pressed={filter === 'changes'} onClick={() => setFilter('changes')}>
              差异与新增
            </PreviewKey>
            <PreviewKey aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              全部 {rows.length}
            </PreviewKey>
            <TextField
              type="search"
              aria-label="筛选正式截图"
              placeholder="文件、场景或视角"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
          <div className="review-list">
            {!visible.length && <p role="status">没有符合条件的截图</p>}
            {visible.map(({ name, outcome }) => (
              <PreviewKey
                key={name}
                aria-pressed={name === current?.name}
                onClick={() => setSelected(name)}
              >
                {labels[outcome]} · {name}
              </PreviewKey>
            ))}
          </div>
        </aside>
        {current && image && (
          <main key={current.name}>
            <strong>
              {labels[current.outcome]} · {current.name}
            </strong>
            <p>
              {image.project} · {image.file} {image.region}
            </p>
            <p>
              {state
                ? `${state.group} / ${state.scene} / ${state.recipe} · ${state.actor}${state.seat === null ? '' : ` · seat ${state.seat}`} · ${state.width}×${state.height}`
                : '未映射场景视角，按原图核对'}
            </p>
            <Pictures path={`${source.run}/${data.version}/${current.name}`} name={current.name} />
          </main>
        )}
      </div>
    </>
  );
}

function RunReport({ id }: { id: string }) {
  const { data, error } = useReviewData(id, report);
  if (error) return <p role="alert">{error}</p>;
  return data ? <Results data={data} /> : <p role="status">正在校验运行 #{id} 的报告…</p>;
}

/** Read-only Actions evidence, separate from the local scene gallery. */
export function ReviewBrowser() {
  const { data, error } = useReviewData('runs', runs);
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const id = new URLSearchParams(location.search).get('review');
  function open(input: string) {
    const text = input.trim();
    const number = text.startsWith(repository)
      ? text.slice(repository.length).split(/[?#]/)[0]?.replace(/\/$/, '')
      : text;
    if (!number || !/^[1-9]\d{0,15}$/.test(number)) {
      setInvalid(true);
      return;
    }
    location.assign(`?review=${number}`);
  }
  return (
    <div className="preview-shell review-browser">
      <header className="preview-controls">
        <PreviewKey onClick={() => location.assign(location.pathname)}>← 画廊</PreviewKey>
        <strong>CI 视觉审核 · 只读</strong>
        {data?.length ? (
          <label htmlFor="review-run">
            <span id="review-run-label">近期运行</span>
            <Select
              id="review-run"
              labelId="review-run-label"
              name="review-run"
              title="近期运行"
              value={null}
              placeholder="选择运行"
              options={data.map((run) => ({
                value: String(run.id),
                label: `#${run.id} · ${run.attempt} · ${run.event} · ${run.head.slice(0, 8)} · ${run.title}`,
              }))}
              onChange={open}
            />
          </label>
        ) : (
          <span role="status">
            {data ? '暂无近期运行' : error ? '列表不可用' : '正在读取近期运行…'}
          </span>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            open(value);
          }}
        >
          <TextField
            aria-label="运行链接或 ID"
            placeholder="粘贴运行链接或 ID"
            value={value}
            onChange={(event) => setValue(event.currentTarget.value)}
          />
          <PreviewKey onClick={() => open(value)}>加载</PreviewKey>
        </form>
      </header>
      {error && <p role="alert">{error}</p>}
      {invalid && <p role="alert">请输入本仓库的 Actions 运行链接或数字 ID。</p>}
      {!id ? (
        <p>选择近期运行或粘贴链接，查看固定 Linux 环境生成的正式 PNG。查看不会批准或更新基线。</p>
      ) : /^[1-9]\d{0,15}$/.test(id) ? (
        <RunReport id={id} />
      ) : (
        <p role="alert">运行编号无效。</p>
      )}
    </div>
  );
}
