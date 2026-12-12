import './WordCategoryManager.css';

/**
 * 分类管理: one game's categories as D1 holds them — order (drag), create (name only), rename,
 * merge into another category, delete (only an empty one), and fibking's search queries. The
 * Worker owns every rule (`platform/wordSupply/categories.ts`); this panel shows its refusals by
 * their `reason`. A row is one entry: its handle drags it, the rest pushes the category's detail
 * (`PanelSubpage`), which holds the adult mark, the counts, fibking's search queries and the
 * rename / merge / delete keys. Merge and delete cannot be undone and ask on a decision card first.
 */
import {
  type GameWordGame,
  wordCategoryNameSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IconButton } from '@/components/IconButton';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { OptionRow } from '@/components/OptionRow';
import { closeUnlessUnsaved, PanelDialog, PanelSubpage } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { SectionHeading } from '@/components/SectionHeading';
import { SortableList, type SortableRowHandle } from '@/components/SortableList';
import { TextField } from '@/components/TextField';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { AdminApiError } from '@/features/admin/services/adminAuth';
import {
  addFibWordSearch,
  type AdminWordCategory,
  categoryReferenceCount,
  createWordCategory,
  deleteWordCategory,
  fetchWordCategories,
  mergeWordCategory,
  renameWordCategory,
  reorderWordCategories,
  setWordCategoryAudience,
} from '@/features/admin/services/wordCategoriesApi';
import { gameDisplayName } from '@/games/catalog';
import { CANCEL_KEY, showAlert } from '@/utils/alert';
import { log } from '@/utils/logger';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconReorder from '~icons/ion/reorder-three';

import { AsyncBoundary } from '../components/Primitives';
import { useSubmissionCommand } from './useSubmissionCommand';

const logger = log.extend('AdminWordCategories');

/** The Worker's refusal reasons, as the admin reads them. */
const REFUSAL_COPY: Readonly<Record<string, string>> = {
  CATEGORY_NAME_TAKEN: '已有同名分类',
  CATEGORY_NOT_FOUND: '分类已不存在，请刷新',
  CATEGORY_IN_USE: '分类里还有内容，先合并到其他分类',
  CATEGORY_ORDER_INVALID: '分类列表已变化，请刷新后再排序',
  CATEGORY_MERGE_INTO_SELF: '不能合并到自己',
  CATEGORY_SUBMISSIONS_REVIEWING: '有投稿正在审核，审核结束后再操作',
  CATEGORY_WORDS_NOT_FOUND: '部分词条已不存在，请刷新',
  VALIDATION_ERROR: '名字不符合要求',
};

/** What a failed category request shows: the refusal by reason, or the error itself. */
export function categoryFailureMessage(error: Error): string {
  if (error instanceof AdminApiError) return REFUSAL_COPY[error.reason] ?? error.reason;
  return error.message;
}

export function wordCategoriesQuery(game: GameWordGame) {
  return adminQueryOptions('words', { game, section: 'categories' }, (signal) =>
    fetchWordCategories(game, signal),
  );
}

function referenceParts(category: AdminWordCategory): string[] {
  const parts = [`${category.totalWords} 个词`];
  if (category.packs > 0) parts.push(`${category.packs} 个包`);
  if (category.submissions > 0) parts.push(`${category.submissions} 条投稿`);
  if (category.searches !== null) parts.push(`${category.searches.length} 条搜索词`);
  return parts;
}

function referenceSummary(category: AdminWordCategory): string {
  return referenceParts(category).join(' · ');
}

/** Where the panel is open, and its exit hook; the page holds the closing panel. */
interface DialogPresence {
  readonly open: boolean;
  readonly onExitComplete: () => void;
}

/** The one subpage pushed from the panel's content: the create form or one category's detail. */
type Sheet = { readonly kind: 'create' } | { readonly kind: 'detail'; readonly categoryId: string };

/** The detail's own next step, pushed over it. */
type Inner = { readonly kind: 'rename' } | { readonly kind: 'merge' };

/** Where focus lands once a deleted or merged category's detail has left. */
type FocusTarget = { readonly kind: 'row'; readonly id: string } | { readonly kind: 'create' };

export function WordCategoryManager({
  game,
  open,
  onExitComplete,
  onClose,
}: DialogPresence & { game: GameWordGame; onClose: () => void }) {
  const categories = useQuery(wordCategoriesQuery(game));
  const keys = useKeyGroup('分类管理');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [order, setOrder] = useState<readonly string[] | null>(null);
  const reorder = useSubmissionCommand(
    (ids: readonly string[]) => reorderWordCategories(game, ids).then(() => undefined),
    '分类排序',
  );
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const createKey = useRef<HTMLButtonElement>(null);
  // A ref, not state: it is read and cleared by the layout effect below (set-state-in-effect).
  const pendingFocusTarget = useRef<FocusTarget | null>(null);
  const onCategoryGone = useCallback((focus: FocusTarget) => {
    pendingFocusTarget.current = focus;
    setSheet(null);
  }, []);
  useLayoutEffect(() => {
    const target = pendingFocusTarget.current;
    if (sheet !== null || target === null) return;
    pendingFocusTarget.current = null;
    const row = target.kind === 'row' ? rows.current.get(target.id) : undefined;
    if (target.kind === 'row' && row === undefined) {
      logger.warn('Focus target row is not in the list', { game, categoryId: target.id });
    }
    const focusTo = row ?? createKey.current;
    if (focusTo === null) throw new Error('[FAIL-FAST] 分类管理: the 新建分类 key is not mounted');
    focusTo.focus();
  }, [sheet, game]);
  const registerRow = useCallback((id: string, element: HTMLButtonElement) => {
    rows.current.set(id, element);
    return () => {
      rows.current.delete(id);
    };
  }, []);
  return (
    <KeyGroupProvider group={keys}>
      <PanelDialog
        open={open}
        onExitComplete={onExitComplete}
        title={`${gameDisplayName(game)} · 分类管理`}
        closeLabel="关闭分类管理"
        presentation="centered"
        height="full"
        unsavedChanges={{ isDirty: false, isSubmitting: keys.holds('any') || reorder.isPending }}
        onClose={onClose}
        footer={
          <div className="admin-panel-actions">
            <Button ref={createKey} onClick={() => setSheet({ kind: 'create' })}>
              新建分类
            </Button>
          </div>
        }
      >
        <AsyncBoundary query={categories}>
          {(data) => {
            // While a drop saves, the list shows the dropped order; the refetch replaces it.
            const shown =
              order === null
                ? data
                : order.flatMap((id) => data.filter((category) => category.id === id));
            return (
              <>
                {reorder.error !== null && (
                  <p role="alert" className="admin-error-box">
                    排序未保存：{categoryFailureMessage(reorder.error)}
                  </p>
                )}
                <SortableList
                  label="分类，拖动排序"
                  itemLabel={(category) => category.name}
                  items={shown}
                  disabled={reorder.isPending}
                  onReorder={(ids) => {
                    setOrder(ids);
                    reorder.mutate(ids, { onSettled: () => setOrder(null) });
                  }}
                  renderItem={(category, handle) => (
                    <CategoryRow
                      category={category}
                      handleProps={handle.handleProps}
                      register={registerRow}
                      onOpen={() => setSheet({ kind: 'detail', categoryId: category.id })}
                    />
                  )}
                />
                {sheet?.kind === 'create' && (
                  <NameStep
                    title="新建分类"
                    initial=""
                    save={(name) => createWordCategory(game, name)}
                    onDone={() => setSheet(null)}
                  />
                )}
                {sheet?.kind === 'detail' && (
                  <CategoryDetail
                    game={game}
                    categoryId={sheet.categoryId}
                    categories={data}
                    onBack={() => setSheet(null)}
                    onCategoryGone={onCategoryGone}
                  />
                )}
              </>
            );
          }}
        </AsyncBoundary>
      </PanelDialog>
    </KeyGroupProvider>
  );
}

/** A row is one entry into its category: the handle drags it, the rest opens its detail. */
function CategoryRow({
  category,
  handleProps,
  register,
  onOpen,
}: {
  category: AdminWordCategory;
  handleProps: SortableRowHandle['handleProps'];
  register: (id: string, element: HTMLButtonElement) => () => void;
  onOpen: () => void;
}) {
  const nameId = useId();
  const adultId = useId();
  const countsId = useId();
  return (
    <div className="admin-category-row">
      <IconButton
        {...handleProps}
        variant="plain"
        size="sm"
        label={`拖动「${category.name}」排序`}
        icon={<IconReorder aria-hidden />}
      />
      <Pressable
        ref={(element) => (element === null ? undefined : register(category.id, element))}
        fullWidth
        focusRing="inset"
        aria-labelledby={category.isAdult ? `${nameId} ${adultId}` : nameId}
        aria-describedby={countsId}
        onClick={onOpen}
      >
        <span className="admin-category-entry">
          <span className="admin-category-text">
            <strong id={nameId}>{category.name}</strong>
            <span id={countsId} className="admin-muted">
              <span className="admin-category-count">在库 {category.activeWords}</span>
              {' · '}
              <span className="admin-category-count">{category.totalWords} 个词</span>
            </span>
          </span>
          {category.isAdult && (
            <span id={adultId}>
              <Badge tone="warning">成人</Badge>
            </span>
          )}
          <IconChevronForward aria-hidden className="admin-category-chevron" />
        </span>
      </Pressable>
    </div>
  );
}

function CountList({ category }: { category: AdminWordCategory }) {
  // Each count is one unbreakable item; the dots are CSS, so a wrap never strands one.
  // role="list": Safari drops list semantics from a `list-style: none` / flex list.
  return (
    <div className="admin-muted admin-category-counts">
      <ul role="list">
        {[`在库 ${category.activeWords}`, ...referenceParts(category)].map((part) => (
          <li key={part}>{part}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The detail of the category with `categoryId`, read from the list. Its layout effect is the one
 * way out after the category leaves the list: deleted or merged from here (focus goes where the
 * action set it), or from elsewhere (logged, focus goes to 新建分类).
 */
function CategoryDetail({
  game,
  categoryId,
  categories,
  onBack,
  onCategoryGone,
}: {
  game: GameWordGame;
  categoryId: string;
  categories: readonly AdminWordCategory[];
  onBack: () => void;
  onCategoryGone: (focus: FocusTarget) => void;
}) {
  const category = categories.find((item) => item.id === categoryId);
  const pendingFocus = useRef<FocusTarget | null>(null);
  useLayoutEffect(() => {
    if (category !== undefined) return;
    if (pendingFocus.current !== null) {
      onCategoryGone(pendingFocus.current);
      return;
    }
    logger.warn('Category left the list while its detail was open', { game, categoryId });
    onCategoryGone({ kind: 'create' });
  }, [category, categoryId, game, onCategoryGone]);
  if (category === undefined) return null;
  // Leaves once the refetched list no longer has the category (the effect above), not when the
  // request returns: the row is still rendered then, and focus would return to it.
  const leaveAfter = async (focus: FocusTarget, run: () => Promise<void>) => {
    pendingFocus.current = focus;
    try {
      await run();
    } catch (error) {
      pendingFocus.current = null;
      throw error;
    }
  };
  const index = categories.indexOf(category);
  const neighbour = categories[index + 1] ?? categories[index - 1];
  return (
    <CategoryDetailBody
      game={game}
      category={category}
      categories={categories}
      onBack={onBack}
      deleteCategory={(run) =>
        leaveAfter(
          neighbour === undefined ? { kind: 'create' } : { kind: 'row', id: neighbour.id },
          run,
        )
      }
      mergeInto={(targetId, run) => leaveAfter({ kind: 'row', id: targetId }, run)}
    />
  );
}

function CategoryDetailBody({
  game,
  category,
  categories,
  onBack,
  deleteCategory,
  mergeInto,
}: {
  game: GameWordGame;
  category: AdminWordCategory;
  categories: readonly AdminWordCategory[];
  onBack: () => void;
  deleteCategory: (run: () => Promise<void>) => Promise<void>;
  mergeInto: (targetId: string, run: () => Promise<void>) => Promise<void>;
}) {
  const keys = useKeyGroup('分类详情');
  const formId = useId();
  const [inner, setInner] = useState<Inner | null>(null);
  const [query, setQuery] = useState('');
  const audience = useSubmissionCommand(
    (isAdult: boolean) => setWordCategoryAudience(game, category.id, isAdult).then(() => undefined),
    '切换成人标记',
  );
  const remove = useSubmissionCommand(
    () => deleteWordCategory(game, category.id).then(() => undefined),
    '删除分类',
  );
  const add = useSubmissionCommand(async (value: string) => {
    await addFibWordSearch(category.id, value);
  }, '添加搜索词');
  const audienceKey: SubmitKey = {
    key: 'audience',
    label: `切换「${category.name}」成人标记`,
    action: () => audience.mutateAsync(!category.isAdult),
  };
  const deleteKey: SubmitKey = {
    key: 'delete',
    label: `删除「${category.name}」`,
    ask: (run) => {
      if (categoryReferenceCount(category) > 0) {
        showAlert(`「${category.name}」不能删除`, `还有 ${referenceSummary(category)}。`);
        return;
      }
      showAlert(`删除「${category.name}」？`, '删除后不能恢复。', {
        kind: 'confirm',
        danger: true,
        confirm: { label: '删除', onPress: run },
        dismiss: CANCEL_KEY,
      });
    },
    action: () => deleteCategory(() => remove.mutateAsync()),
  };
  const addKey: SubmitKey = {
    key: 'add',
    label: '添加搜索词',
    action: async () => {
      const value = query.trim();
      if (value === '') return;
      await add.mutateAsync(value);
      setQuery('');
    },
  };
  return (
    <KeyGroupProvider group={keys}>
      <PanelSubpage
        title={category.name}
        unsavedChanges={{
          isDirty: category.searches !== null && query.trim() !== '',
          isSubmitting: keys.holds('any'),
        }}
        onBack={onBack}
        footer={
          <div className="admin-panel-actions">
            <Button variant="secondary" onClick={() => setInner({ kind: 'rename' })}>
              改名
            </Button>
            <Button variant="secondary" onClick={() => setInner({ kind: 'merge' })}>
              合并到…
            </Button>
            <Button variant="danger-outline" submit={deleteKey}>
              删除
            </Button>
          </div>
        }
      >
        <div className="admin-category-audience">
          {category.isAdult && <Badge tone="warning">成人</Badge>}
          <Button variant="secondary" size="sm" submit={audienceKey}>
            {category.isAdult ? '取消成人' : '标为成人'}
          </Button>
        </div>
        {audience.error !== null && (
          <p role="alert" className="admin-error-box">
            {categoryFailureMessage(audience.error)}
          </p>
        )}
        <CountList category={category} />
        {category.searches !== null && (
          <section className="admin-category-searches-section">
            <SectionHeading tier="group">搜索词</SectionHeading>
            {category.searches.length === 0 ? (
              <p className="admin-muted">没有搜索词，不能补词。</p>
            ) : (
              <ol className="admin-category-searches">
                {category.searches.map((search) => (
                  <li key={search.id}>{search.query}</li>
                ))}
              </ol>
            )}
            <form
              id={formId}
              className="admin-toolbar admin-category-search-form"
              onSubmit={keys.form(addKey).onSubmit}
            >
              <DraftFieldset legend="新搜索词">
                <TextField
                  name="query"
                  autoComplete="off"
                  aria-label="新搜索词"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </DraftFieldset>
              <Button type="submit" variant="secondary" submit={addKey}>
                添加
              </Button>
            </form>
            {add.error !== null && (
              <p role="alert" className="admin-error-box">
                {categoryFailureMessage(add.error)}
              </p>
            )}
          </section>
        )}
        {remove.error !== null && (
          <p role="alert" className="admin-error-box admin-category-error">
            {categoryFailureMessage(remove.error)}
          </p>
        )}
        {inner?.kind === 'rename' && (
          <NameStep
            title={`改名「${category.name}」`}
            initial={category.name}
            save={(name) => renameWordCategory(game, category.id, name)}
            onDone={() => setInner(null)}
          />
        )}
        {inner?.kind === 'merge' && (
          <MergeStep
            game={game}
            from={category}
            categories={categories}
            mergeInto={mergeInto}
            onBack={() => setInner(null)}
          />
        )}
      </PanelSubpage>
    </KeyGroupProvider>
  );
}

function NameStep({
  title,
  initial,
  save,
  onDone,
}: {
  title: string;
  initial: string;
  save: (name: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const formId = useId();
  const keys = useKeyGroup(title);
  const [name, setName] = useState(initial);
  const [invalid, setInvalid] = useState('');
  const command = useSubmissionCommand(async (value: string) => {
    await save(value);
  }, title);
  const saveKey: SubmitKey = {
    key: 'save',
    label: '保存',
    action: async () => {
      const parsed = wordCategoryNameSchema.safeParse(name.trim());
      if (!parsed.success) {
        setInvalid(parsed.error.issues.map((issue) => issue.message).join('；'));
        return;
      }
      setInvalid('');
      await command.mutateAsync(parsed.data);
      onDone();
    },
  };
  const unsavedChanges = { isDirty: name !== initial, isSubmitting: keys.holds('any') };
  return (
    <KeyGroupProvider group={keys}>
      <PanelSubpage
        title={title}
        unsavedChanges={unsavedChanges}
        onBack={onDone}
        footer={
          <div className="admin-panel-actions">
            <DraftFieldset legend={`取消${title}`}>
              <Button
                variant="secondary"
                onClick={() => closeUnlessUnsaved(title, unsavedChanges, onDone)}
              >
                取消
              </Button>
            </DraftFieldset>
            <Button type="submit" form={formId} submit={saveKey}>
              保存
            </Button>
          </div>
        }
      >
        <form id={formId} className="admin-submission-form" onSubmit={keys.form(saveKey).onSubmit}>
          <DraftFieldset legend="分类名字">
            <label>
              名字
              <TextField
                name="name"
                required
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          </DraftFieldset>
          {(invalid !== '' || command.error !== null) && (
            <p role="alert" className="admin-error-box">
              {invalid !== '' ? invalid : command.error && categoryFailureMessage(command.error)}
            </p>
          )}
        </form>
      </PanelSubpage>
    </KeyGroupProvider>
  );
}

function MergeStep({
  game,
  from,
  categories,
  mergeInto,
  onBack,
}: {
  game: GameWordGame;
  from: AdminWordCategory;
  categories: readonly AdminWordCategory[];
  /** Runs the merge; on success the detail leaves with this step (`CategoryDetail`). */
  mergeInto: (targetId: string, run: () => Promise<void>) => Promise<void>;
  onBack: () => void;
}) {
  const keys = useKeyGroup('合并分类');
  const [target, setTarget] = useState<AdminWordCategory | null>(null);
  const merge = useSubmissionCommand(async (to: string) => {
    await mergeWordCategory(game, from.id, to);
  }, '合并分类');
  const mergeKey: SubmitKey = {
    key: 'merge',
    label: '合并',
    ask: (run) => {
      if (target === null) return;
      showAlert(
        `把「${from.name}」合并到「${target.name}」？`,
        `${referenceSummary(from)}都会改到「${target.name}」，「${from.name}」随后删除，不能撤销。`,
        {
          kind: 'confirm',
          danger: true,
          confirm: { label: '合并', onPress: run },
          dismiss: CANCEL_KEY,
        },
      );
    },
    action: async () => {
      if (target === null) throw new Error('[FAIL-FAST] 合并分类: confirmed without a target');
      const to = target.id;
      await mergeInto(to, () => merge.mutateAsync(to));
    },
  };
  return (
    <KeyGroupProvider group={keys}>
      <PanelSubpage
        title={`把「${from.name}」合并到…`}
        unsavedChanges={{ isDirty: false, isSubmitting: keys.holds('any') }}
        onBack={onBack}
        footer={
          <div className="admin-panel-actions">
            <Button variant="danger" submit={mergeKey} disabled={target === null}>
              合并
            </Button>
          </div>
        }
      >
        <div className="admin-choice-list" role="radiogroup" aria-label="合并到的分类">
          {categories
            .filter((category) => category.id !== from.id)
            .map((category) => (
              <OptionRow
                key={category.id}
                label={category.name}
                count={category.activeWords.toLocaleString('zh-CN')}
                selected={target?.id === category.id}
                onPress={() => setTarget(category)}
              />
            ))}
        </div>
        {merge.error !== null && (
          <p role="alert" className="admin-error-box">
            {categoryFailureMessage(merge.error)}
          </p>
        )}
      </PanelSubpage>
    </KeyGroupProvider>
  );
}
