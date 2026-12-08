import './WordCategoryManager.css';

/**
 * 分类管理: one game's categories as D1 holds them — order (drag), create (name only), rename,
 * merge into another category, delete (only an empty one), and fibking's search queries. The
 * Worker owns every rule (`platform/wordSupply/categories.ts`); this panel shows its refusals by
 * their `reason`. A form is a step pushed over the list (`PanelSubpage`); merge and delete cannot
 * be undone and ask on a decision card first.
 */
import {
  type GameWordGame,
  wordCategoryNameSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IconButton } from '@/components/IconButton';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { OptionRow } from '@/components/OptionRow';
import { closeUnlessUnsaved, PanelDialog, PanelSubpage } from '@/components/PanelDialog';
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
} from '@/features/admin/services/wordCategoriesApi';
import { gameDisplayName } from '@/games/catalog';
import { CANCEL_KEY, showAlert } from '@/utils/alert';
import IconReorder from '~icons/ion/reorder-three';

import { AsyncBoundary } from '../components/Primitives';
import { useSubmissionCommand } from './useSubmissionCommand';

/** The Worker's refusal reasons, as the admin reads them. */
const REFUSAL_COPY: Readonly<Record<string, string>> = {
  CATEGORY_NAME_TAKEN: '已有同名分类',
  CATEGORY_NOT_FOUND: '分类已不存在，请刷新',
  CATEGORY_IN_USE: '分类里还有内容，先合并到其他分类',
  CATEGORY_ORDER_INVALID: '分类列表已变化，请刷新后再排序',
  CATEGORY_MERGE_INTO_SELF: '不能合并到自己',
  CATEGORY_SUBMISSIONS_REVIEWING: '有投稿正在审核，审核结束后再操作',
  CATEGORY_WORDS_NOT_FOUND: '部分词条已不存在，请刷新',
  CATEGORY_TOO_MANY_WORDS: '一次搬的词太多',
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

type Step =
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly category: AdminWordCategory }
  | { readonly kind: 'merge'; readonly category: AdminWordCategory }
  | { readonly kind: 'searches'; readonly category: AdminWordCategory };

export function WordCategoryManager({
  game,
  open,
  onExitComplete,
  onClose,
}: DialogPresence & { game: GameWordGame; onClose: () => void }) {
  const categories = useQuery(wordCategoriesQuery(game));
  const keys = useKeyGroup('分类管理');
  const [step, setStep] = useState<Step | null>(null);
  const [order, setOrder] = useState<readonly string[] | null>(null);
  const reorder = useSubmissionCommand(
    (ids: readonly string[]) => reorderWordCategories(game, ids).then(() => undefined),
    '分类排序',
  );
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
            <Button onClick={() => setStep({ kind: 'create' })}>新建分类</Button>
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
                      game={game}
                      category={category}
                      handleProps={handle.handleProps}
                      onStep={setStep}
                    />
                  )}
                />
                {step !== null && (
                  <CategoryStep
                    game={game}
                    step={step}
                    categories={data}
                    onDone={() => setStep(null)}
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

function CategoryRow({
  game,
  category,
  handleProps,
  onStep,
}: {
  game: GameWordGame;
  category: AdminWordCategory;
  handleProps: SortableRowHandle['handleProps'];
  onStep: (step: Step) => void;
}) {
  const remove = useSubmissionCommand(
    () => deleteWordCategory(game, category.id).then(() => undefined),
    '删除分类',
  );
  const references = categoryReferenceCount(category);
  const deleteKey: SubmitKey = {
    key: `delete:${category.id}`,
    label: `删除「${category.name}」`,
    ask: (run) => {
      if (references > 0) {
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
    action: () => remove.mutateAsync(),
  };
  return (
    <article className="admin-category-row" aria-label={category.name}>
      <IconButton
        {...handleProps}
        variant="plain"
        size="sm"
        label={`拖动「${category.name}」排序`}
        icon={<IconReorder aria-hidden />}
      />
      <div className="admin-category-text">
        <strong>{category.name}</strong>
        {/* Each count is one unbreakable unit; lines break only between counts, balanced. */}
        <span className="admin-muted admin-category-counts">
          {[`在库 ${category.activeWords}`, ...referenceParts(category)].map((part, index) => (
            <Fragment key={part}>
              {index > 0 && ' · '}
              <span>{part}</span>
            </Fragment>
          ))}
        </span>
      </div>
      <div className="admin-row-actions">
        <Button variant="secondary" size="sm" onClick={() => onStep({ kind: 'rename', category })}>
          改名
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onStep({ kind: 'merge', category })}>
          合并到…
        </Button>
        {category.searches !== null && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onStep({ kind: 'searches', category })}
          >
            搜索词
          </Button>
        )}
        <Button variant="danger-outline" size="sm" submit={deleteKey}>
          删除
        </Button>
      </div>
      {remove.error !== null && (
        <p role="alert" className="admin-error-box admin-category-error">
          {categoryFailureMessage(remove.error)}
        </p>
      )}
    </article>
  );
}

function CategoryStep({
  game,
  step,
  categories,
  onDone,
}: {
  game: GameWordGame;
  step: Step;
  categories: readonly AdminWordCategory[];
  onDone: () => void;
}) {
  switch (step.kind) {
    case 'create':
      return (
        <NameStep
          title="新建分类"
          initial=""
          save={(name) => createWordCategory(game, name)}
          onDone={onDone}
        />
      );
    case 'rename':
      return (
        <NameStep
          title={`改名「${step.category.name}」`}
          initial={step.category.name}
          save={(name) => renameWordCategory(game, step.category.id, name)}
          onDone={onDone}
        />
      );
    case 'merge':
      return <MergeStep game={game} from={step.category} categories={categories} onDone={onDone} />;
    case 'searches': {
      // The list refetches after an add; read the category from it, not from the step.
      const current = categories.find((category) => category.id === step.category.id);
      if (current === undefined) return null;
      return <SearchesStep category={current} onDone={onDone} />;
    }
  }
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
  onDone,
}: {
  game: GameWordGame;
  from: AdminWordCategory;
  categories: readonly AdminWordCategory[];
  onDone: () => void;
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
      await merge.mutateAsync(target.id);
      onDone();
    },
  };
  return (
    <KeyGroupProvider group={keys}>
      <PanelSubpage
        title={`把「${from.name}」合并到…`}
        unsavedChanges={{ isDirty: false, isSubmitting: keys.holds('any') }}
        onBack={onDone}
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

function SearchesStep({ category, onDone }: { category: AdminWordCategory; onDone: () => void }) {
  const formId = useId();
  const keys = useKeyGroup('搜索词');
  const [query, setQuery] = useState('');
  const add = useSubmissionCommand(async (value: string) => {
    await addFibWordSearch(category.id, value);
  }, '添加搜索词');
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
  const searches = category.searches ?? [];
  return (
    <KeyGroupProvider group={keys}>
      <PanelSubpage
        title={`「${category.name}」的搜索词`}
        unsavedChanges={{ isDirty: query.trim() !== '', isSubmitting: keys.holds('any') }}
        onBack={onDone}
        footer={null}
      >
        {searches.length === 0 ? (
          <p className="admin-muted">没有搜索词，不能补词。</p>
        ) : (
          <ol className="admin-category-searches">
            {searches.map((search) => (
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
      </PanelSubpage>
    </KeyGroupProvider>
  );
}
