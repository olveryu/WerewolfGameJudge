/** Pictionary room actions that drive only visible production UI and authoritative state. */

import { expect } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  BROADCAST_SETTLE_MS,
  FIRST_LOAD_TIMEOUT_MS,
  RELAY_STEP_ADVANCE_MS,
} from '../helpers/budgets';
import { awaitCommit, type CommitReceipt, isGameBegin } from '../helpers/command-frames';
import { dismissDialogByOutsideClick } from '../helpers/ui';
import { RoomPage } from './RoomPage';

const PHONE_STAGE_MAX_WIDTH = 430;
/** The drawing stays usable only if it keeps at least this share of the
 *  viewport height — a relative floor, so it holds at any viewport size. */
const MIN_TASK_MEDIA_VIEWPORT_FRACTION = 0.2;

/** Accessible names of the drawing tools in the tool panel, keyed by tool id. */
const DRAWING_TOOL_LABELS = {
  brush: '画笔',
  eraser: '橡皮',
  line: '直线',
  rectangle: '矩形',
  ellipse: '椭圆',
  fill: '填充',
} as const;

/** Tools exercised with one stroke each, in this order. */
const STROKE_TOOLS = ['line', 'rectangle', 'ellipse', 'eraser'] as const;

/** Operates one real player's Pictionary room surface. */
export class PictionaryRoomPage extends RoomPage {
  /** Start the round from the shared host-management panel. */
  async startRound(): Promise<void> {
    const receipt = await this.clickRoomActionAndConfirm(
      TESTIDS.startGameButton,
      '开始游戏？',
      isGameBegin,
    );
    await expect(
      this.page.getByTestId(TESTIDS.pictionaryStageFrame),
      receipt.uiMessage('the stage frame shown'),
    ).toBeVisible();
  }

  /**
   * Wait until the stage information bar shows this relay step, then return the task frame.
   * The step closes on the server once every task is in (see RELAY_STEP_ADVANCE_MS).
   */
  private async waitForRelayStep(step: number, totalSteps: number) {
    await expect(this.page.getByTestId(TESTIDS.roomStageChip('step'))).toHaveText(
      `第 ${step}/${totalSteps} 棒`,
      { timeout: RELAY_STEP_ADVANCE_MS },
    );
    return this.page.getByTestId(TESTIDS.pictionaryStageFrame);
  }

  /** Wait for the opening prompt composer with no inherited context. */
  async expectPromptStep(step: number, totalSteps: number): Promise<void> {
    const stage = await this.waitForRelayStep(step, totalSteps);
    await expect(stage.getByTestId(TESTIDS.roomTaskHeadingTitle)).toHaveText('写下一个题目');
    const input = this.page.getByTestId(TESTIDS.pictionaryTextInput);
    await expect(input).toBeVisible();
    await expect(input).toHaveAccessibleName('接龙题目');
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingImageButton)).toHaveCount(0);
  }

  async completePromptEditing(text: string): Promise<CommitReceipt> {
    await this.page.getByTestId(TESTIDS.pictionaryTextInput).fill(text);
    const submitButton = this.page.getByTestId(TESTIDS.pictionaryTextSubmitButton);
    await expect(submitButton).toHaveAccessibleName('完成编辑');
    await expect(submitButton).toBeEnabled();
    return awaitCommit(this.page, 'pictionary.text.submit', submitButton);
  }

  /** Prove that a ready text draft can return to editing before collection. */
  async reviseReadyPrompt(initialText: string, finalText: string): Promise<void> {
    const input = this.page.getByTestId(TESTIDS.pictionaryTextInput);
    const completionButton = this.page.getByTestId(TESTIDS.pictionaryTextSubmitButton);
    await input.fill(initialText);
    const ready = await awaitCommit(this.page, 'pictionary.text.submit', completionButton);
    await expect(input, ready.uiMessage('the draft locked')).not.toBeEditable();
    await expect(completionButton).toHaveAccessibleName('继续编辑');
    await completionButton.click();
    await expect(input).toBeEditable();
    await input.fill(finalText);
    const readyAgain = await awaitCommit(this.page, 'pictionary.text.submit', completionButton);
    await expect(input, readyAgain.uiMessage('the draft locked')).not.toBeEditable();
  }

  /** Assert a drawing task with its inherited context card and complete tool set. */
  async expectDrawingStep(step: number, totalSteps: number): Promise<void> {
    const stage = await this.waitForRelayStep(step, totalSteps);
    await expect(stage.getByTestId(TESTIDS.roomTaskHeadingContent)).toBeVisible();
    await expect(stage.getByTestId(TESTIDS.pictionaryDrawingCanvas)).toBeVisible();
    const canvasBounds = await stage.getByTestId(TESTIDS.pictionaryDrawingCanvas).boundingBox();
    if (canvasBounds === null) throw new Error('Pictionary canvas has no browser layout box');
    // Split (DESIGN.md Room arrangement), the tools stand in the side column beside the canvas;
    // in the column they sit below it.
    const isSplit = (await this.arrangement(stage)) === 'split';
    if (!isSplit) {
      const heading = await stage.getByTestId(TESTIDS.roomTaskHeading).boundingBox();
      if (heading === null) throw new Error('Pictionary prompt is missing');
      const gap = canvasBounds.y - (heading.y + heading.height);
      expect(gap, 'the prompt does not cover the paper').toBeGreaterThanOrEqual(-1);
      expect(gap, 'the prompt stays within one side gutter of the paper').toBeLessThanOrEqual(
        canvasBounds.x + 1,
      );
    }
    const toolbarBounds = [];
    for (const toolbarButton of [
      TESTIDS.drawingToolbarToolButton,
      TESTIDS.drawingToolbarColorButton,
      TESTIDS.drawingToolbarWidthButton,
      TESTIDS.drawingToolbarUndoButton,
      TESTIDS.drawingToolbarRedoButton,
    ]) {
      const button = stage.getByTestId(toolbarButton);
      await expect(button).toBeInViewport({ ratio: 1 });
      const toolBounds = await button.boundingBox();
      if (toolBounds === null) {
        throw new Error(`Pictionary ${toolbarButton} has no browser layout box`);
      }
      if (isSplit) {
        expect(toolBounds.x).toBeGreaterThanOrEqual(canvasBounds.x + canvasBounds.width);
      } else {
        expect(toolBounds.y).toBeGreaterThanOrEqual(canvasBounds.y + canvasBounds.height);
        expect(
          toolBounds.y - canvasBounds.y - canvasBounds.height,
          'tools stay against the paper',
        ).toBeLessThanOrEqual(toolBounds.height / 2);
      }
      toolbarBounds.push(toolBounds);
    }
    expect(new Set(toolbarBounds.map((bounds) => bounds.y)).size).toBe(1);
    await expect(this.page.getByTestId(TESTIDS.drawingToolbarColorSwatch('红色'))).toHaveCount(0);
    await stage.getByTestId(TESTIDS.drawingToolbarToolButton).click();
    for (const [tool, label] of Object.entries(DRAWING_TOOL_LABELS)) {
      const option = this.page.getByTestId(TESTIDS.drawingToolbarToolOption(tool));
      await expect(option).toHaveAccessibleName(label);
      await expect(option).toBeInViewport({ ratio: 1 });
    }
    const clearButton = this.page.getByTestId(TESTIDS.drawingToolbarClearButton);
    await expect(clearButton).toHaveAccessibleName('清空画布');
    await expect(clearButton).toBeInViewport({ ratio: 1 });
    const panelCloseButton = this.page.getByTestId(TESTIDS.drawingToolbarPanelCloseButton);
    await expect(panelCloseButton).toHaveAccessibleName('关闭选择面板');
    await panelCloseButton.click();
    const colorButton = stage.getByTestId(TESTIDS.drawingToolbarColorButton);
    await colorButton.click();
    await this.page.getByTestId(TESTIDS.drawingToolbarColorSwatch('蓝色')).click();
    await expect(colorButton).toHaveAccessibleName('选择颜色，当前蓝色');
    const widthButton = stage.getByTestId(TESTIDS.drawingToolbarWidthButton);
    await widthButton.click();
    await this.page.getByTestId(TESTIDS.drawingToolbarWidthOption(30)).click();
    await expect(widthButton).toHaveAccessibleName('选择粗细，当前 30 像素');
    await colorButton.click();
    // The width sheet may still be playing its exit (its scrim leaves at once), so name the
    // colour panel's own close key.
    const colorPanelCloseButton = this.page
      .getByTestId(TESTIDS.drawingToolbarColorPanel)
      .getByTestId(TESTIDS.drawingToolbarPanelCloseButton);
    await expect(colorPanelCloseButton).toBeVisible();
    await dismissDialogByOutsideClick(this.page, colorPanelCloseButton);
    await expect(stage.getByTestId(TESTIDS.drawingToolbarUndoButton)).toBeDisabled();
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton)).toBeDisabled();
  }

  /** Keep preset colors first and select a custom color using only picker gestures. */
  async exerciseColorPicker(): Promise<void> {
    const colorButton = this.page.getByTestId(TESTIDS.drawingToolbarColorButton);
    const swatch = this.page.getByTestId(TESTIDS.drawingToolbarColorButtonSwatch);
    const initialColor = await swatch.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    const colorButtonBounds = await colorButton.boundingBox();
    await colorButton.click();
    const palette = this.page.getByTestId(TESTIDS.drawingToolbarColorPanel);
    await expect(palette).toHaveAccessibleName('颜色');
    await expect(palette).toBeInViewport({ ratio: 1 });
    const paletteBounds = await palette.boundingBox();
    const viewport = this.page.viewportSize();
    const pinkPreset = this.page.getByTestId(TESTIDS.drawingToolbarColorSwatch('粉色'));
    const customColorButton = this.page.getByTestId(TESTIDS.drawingToolbarCustomColorButton);
    const presetBounds = await pinkPreset.boundingBox();
    const entryBounds = await customColorButton.boundingBox();
    if (!paletteBounds || !viewport || !colorButtonBounds || !presetBounds || !entryBounds) {
      throw new Error('Pictionary color palette has no browser layout box');
    }
    expect(entryBounds.width).toBe(presetBounds.width);
    expect(entryBounds.height).toBe(presetBounds.height);
    expect(entryBounds.y).toBe(presetBounds.y);
    if (viewport.width < 600) {
      expect(paletteBounds.y + paletteBounds.height).toBeCloseTo(viewport.height, 0);
    } else {
      expect(colorButtonBounds.y - paletteBounds.y - paletteBounds.height).toBeCloseTo(8, 0);
    }
    const panel = this.page.getByTestId(TESTIDS.drawingColorPickerArea);
    const hue = this.page.getByTestId(TESTIDS.drawingColorPickerHue);
    await expect(panel).toHaveCount(0);
    await expect(pinkPreset).toBeInViewport({ ratio: 1 });
    await customColorButton.click();
    await expect(panel).toHaveAttribute('aria-label', '饱和度与明度');
    await expect(hue).toHaveAttribute('aria-label', '色相');
    await expect
      .poll(() =>
        this.page.evaluate(
          () =>
            document.querySelectorAll(
              'textarea, input:not([type]), input[type="text"], input[type="search"]',
            ).length,
        ),
      )
      .toBe(0);
    await expect(palette).not.toContainText(/#[0-9a-f]{6}/i);
    for (const control of [panel, hue]) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    const panelBounds = await panel.boundingBox();
    const hueBounds = await hue.boundingBox();
    if (panelBounds === null || hueBounds === null) {
      throw new Error('Pictionary color picker has no browser layout box');
    }
    await this.page.mouse.move(
      hueBounds.x + hueBounds.width * 0.2,
      hueBounds.y + hueBounds.height / 2,
    );
    await this.page.mouse.down();
    await this.page.mouse.move(
      hueBounds.x + hueBounds.width * 0.6,
      hueBounds.y + hueBounds.height / 2,
      { steps: 8 },
    );
    await this.page.mouse.up();
    await this.page.mouse.move(
      panelBounds.x + panelBounds.width * 0.2,
      panelBounds.y + panelBounds.height * 0.2,
    );
    await this.page.mouse.down();
    await this.page.mouse.move(
      panelBounds.x + panelBounds.width * 0.7,
      panelBounds.y + panelBounds.height * 0.4,
      { steps: 8 },
    );
    await this.page.mouse.up();
    await this.page.getByTestId(TESTIDS.drawingToolbarPanelCloseButton).click();
    await expect(colorButton).toHaveAccessibleName('选择颜色，当前自定义颜色');
    const selectedColor = await swatch.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    expect(selectedColor).not.toBe(initialColor);
    await this.drawStroke(2);
    await colorButton.click();
    await expect(panel).toHaveCount(0);
    await customColorButton.click();
    await expect(panel).toBeInViewport({ ratio: 1 });
    const backButton = this.page.getByTestId(TESTIDS.drawingToolbarColorBackButton);
    await expect(backButton).toHaveAccessibleName('返回常用颜色');
    await backButton.click();
    await expect(panel).toHaveCount(0);
    const firstRecentColor = this.page.getByTestId(TESTIDS.drawingToolbarRecentColor(0));
    await expect(firstRecentColor).toHaveAccessibleName('最近颜色 1');
    await expect(this.page.getByTestId(TESTIDS.drawingToolbarRecentColor(1))).toHaveCount(0);
    await this.page.getByTestId(TESTIDS.drawingToolbarColorSwatch('红色')).click();
    await expect(colorButton).toHaveAccessibleName('选择颜色，当前红色');
    await colorButton.click();
    await firstRecentColor.click();
    await expect(swatch).toHaveCSS('background-color', selectedColor);
  }

  /** Draw one non-empty stroke through browser pointer events. */
  async drawStroke(strokeVariant: number): Promise<void> {
    const canvas = this.page.getByTestId(TESTIDS.pictionaryDrawingCanvas);
    await expect(canvas).toBeVisible();
    await canvas.scrollIntoViewIfNeeded();
    await expect(canvas).toBeInViewport({ ratio: 0.9 });
    const bounds = await canvas.boundingBox();
    if (bounds === null) throw new Error('Pictionary canvas has no browser layout box');

    const verticalOffset = strokeVariant * 0.04;
    await canvas.hover({
      position: { x: bounds.width * 0.2, y: bounds.height * (0.2 + verticalOffset) },
    });
    await this.page.mouse.down();
    try {
      await this.page.mouse.move(
        bounds.x + bounds.width * 0.8,
        bounds.y + bounds.height * (0.75 - verticalOffset),
        { steps: 12 },
      );
    } finally {
      await this.page.mouse.up();
    }
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton)).toBeEnabled();
  }

  /** Exercise each drawing operation against the real drawing canvas. */
  async exerciseDrawingTools(step: number, totalSteps: number): Promise<void> {
    const stage = await this.waitForRelayStep(step, totalSteps);
    await this.drawStroke(0);
    const undoButton = stage.getByTestId(TESTIDS.drawingToolbarUndoButton);
    const redoButton = stage.getByTestId(TESTIDS.drawingToolbarRedoButton);
    const toolButton = stage.getByTestId(TESTIDS.drawingToolbarToolButton);
    await expect(undoButton).toBeEnabled();
    await undoButton.click();
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton)).toBeDisabled();
    await expect(redoButton).toBeEnabled();
    await redoButton.click();
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton)).toBeEnabled();
    for (const [toolIndex, tool] of STROKE_TOOLS.entries()) {
      await toolButton.click();
      await this.page.getByTestId(TESTIDS.drawingToolbarToolOption(tool)).click();
      await expect(toolButton).toHaveAccessibleName(`选择工具，当前${DRAWING_TOOL_LABELS[tool]}`);
      await this.drawStroke(toolIndex + 1);
    }
    await stage.getByTestId(TESTIDS.drawingToolbarColorButton).click();
    await this.page.getByTestId(TESTIDS.drawingToolbarColorSwatch('红色')).click();
    await toolButton.click();
    await this.page.getByTestId(TESTIDS.drawingToolbarToolOption('fill')).click();
    const canvas = this.page.getByTestId(TESTIDS.pictionaryDrawingCanvas);
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox();
    if (bounds === null) throw new Error('Pictionary canvas has no browser layout box');
    await canvas.click({ position: { x: bounds.width * 0.05, y: bounds.height * 0.05 } });
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton)).toBeEnabled();
    await toolButton.click();
    await this.page.getByTestId(TESTIDS.drawingToolbarClearButton).click();
    await this.page.getByTestId(TESTIDS.alertButton(0)).click();
    await expect(undoButton).toBeEnabled();
    await toolButton.click();
    await this.page.getByTestId(TESTIDS.drawingToolbarClearButton).click();
    await this.page.getByTestId(TESTIDS.alertButton(1)).click();
    await expect(undoButton).toBeDisabled();
    await expect(this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton)).toBeDisabled();
    await toolButton.click();
    await this.page.getByTestId(TESTIDS.drawingToolbarToolOption('brush')).click();
    await this.drawStroke(0);
  }

  /** The reserve receipt precedes upload. Wait for the PNG commit before asserting readiness. */
  async completeDrawingEditing(): Promise<void> {
    const button = this.page.getByTestId(TESTIDS.pictionaryDrawingSubmitButton);
    await expect(button).toHaveAccessibleName('完成编辑');
    const [receipt, response] = await Promise.all([
      awaitCommit(this.page, 'pictionary.drawing.reserve', button),
      this.page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          /\/submissions\/[^/?]+(?:\?.*)?$/.test(response.url()) &&
          response.ok(),
      ),
    ]);
    expect(response.ok()).toBe(true);
    await expect(button, receipt.uiMessage('drawing committed')).toHaveAccessibleName('继续编辑');
  }

  /** Wait for a guess task and its protected source drawing. */
  async expectGuessStep(step: number, totalSteps: number): Promise<void> {
    const stage = await this.waitForRelayStep(step, totalSteps);
    const input = this.page.getByTestId(TESTIDS.pictionaryTextInput);
    await expect(input).toBeVisible();
    await expect(stage.getByTestId(TESTIDS.roomTaskHeadingTitle)).toHaveText('猜猜画的是什么');
    await expect(input).toHaveAttribute('placeholder', '写下你的猜测');
    await expect(input).toHaveAccessibleName('看图猜词答案');
    const drawing = stage.getByTestId(TESTIDS.pictionaryDrawingImageButton);
    // The previous step's drawing image is fetched over HTTP after the step lands.
    await expect(drawing).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT_MS });
    await expect(drawing).toHaveAccessibleName('上一棒画作，全屏查看');
  }

  /** Open and close the protected drawing's fullscreen preview. */
  async expectFullscreenDrawingPreview(): Promise<void> {
    await this.page.getByTestId(TESTIDS.pictionaryDrawingImageButton).click();
    const preview = this.page.getByTestId(TESTIDS.pictionaryDrawingFullscreenPreview);
    await expect(preview).toBeVisible();
    const closeButton = this.page.getByTestId(TESTIDS.pictionaryDrawingFullscreenCloseButton);
    await expect(closeButton).toHaveAccessibleName('关闭');
    await closeButton.click();
    await expect(preview).not.toBeVisible();
  }

  /** Submit one guess. */
  async completeGuessEditing(text: string): Promise<CommitReceipt> {
    await this.page.getByTestId(TESTIDS.pictionaryTextInput).fill(text);
    const submitButton = this.page.getByTestId(TESTIDS.pictionaryTextSubmitButton);
    await expect(submitButton).toHaveAccessibleName('完成编辑');
    await expect(submitButton).toBeEnabled();
    return awaitCommit(this.page, 'pictionary.text.submit', submitButton);
  }

  /** Wait until synchronized manual gallery playback begins: the last relay step has closed. */
  async expectGallery(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveText('第 1 / 4 本画册', {
      timeout: RELAY_STEP_ADVANCE_MS,
    });
    await expect(this.page.getByTestId(TESTIDS.pictionaryGalleryAlbum)).toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.pictionaryGalleryEntry)).toHaveCount(1);
  }

  /**
   * Assert the authoritative chain and entry cursors shown on this player. The caller holds the
   * host's advance receipt; this page renders the broadcast cursor.
   */
  async expectGalleryPosition(
    chain: number,
    entry: number,
    chainTotal: number,
    entryTotal: number,
  ): Promise<void> {
    const eyebrow = this.page.getByTestId(TESTIDS.galleryAlbumEyebrow);
    await expect(eyebrow).toHaveText(`第 ${chain} / ${chainTotal} 本画册`, {
      timeout: BROADCAST_SETTLE_MS,
    });
    const revealedEntries = this.page.getByTestId(TESTIDS.pictionaryGalleryEntry);
    await expect(revealedEntries).toHaveCount(entry);
    // The entry's visually hidden step line (GalleryRelayEntry), read before its content.
    await expect(revealedEntries.last()).toHaveText(
      new RegExp(`^第 ${entry} / ${entryTotal} 棒，`),
    );
    // Tail follow (GalleryAlbumStage `bottom`): the newest entry is in full view.
    await expect(revealedEntries.last()).toBeInViewport({ ratio: 1 });
  }

  /** Read the cumulative album for cross-player synchronization assertions. */
  async readLatestGalleryEntryText(): Promise<string> {
    const text = await this.page.getByTestId(TESTIDS.pictionaryGalleryEntry).last().textContent();
    if (text === null) throw new Error('Current Pictionary gallery entry has no text content');
    return text;
  }

  /** Advance the authoritative gallery cursor from the host controls. */
  async advanceGallery(): Promise<CommitReceipt> {
    return awaitCommit(
      this.page,
      'pictionary.gallery.advance',
      this.page.getByTestId(TESTIDS.pictionaryGalleryAdvanceButton),
    );
  }

  /**
   * Wait until all synchronized reveals finish and local browsing begins. The caller holds the
   * host's last advance receipt; this page renders its broadcast.
   */
  async expectEnded(): Promise<void> {
    const nextAlbumButton = this.page.getByTestId(
      TESTIDS.galleryPagerNextButton(TESTIDS.pictionaryStageFrame),
    );
    await expect(nextAlbumButton).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
    await expect(nextAlbumButton).toHaveAccessibleName('下一本');
    await expect(this.page.getByTestId(TESTIDS.pictionaryGalleryEntry)).toHaveCount(4);
  }

  /** Assert that desktop viewports retain the product's phone-sized stage. */
  async expectPhoneSizedStage(): Promise<void> {
    const bounds = await this.page.getByTestId(TESTIDS.pictionaryStageFrame).boundingBox();
    if (bounds === null) throw new Error('Pictionary stage has no browser layout box');
    expect(bounds.width).toBeLessThanOrEqual(PHONE_STAGE_MAX_WIDTH);
  }

  async rotateDrawingAndBack(): Promise<void> {
    const frame = this.page.getByTestId(TESTIDS.pictionaryStageFrame);
    const canvas = this.page.getByTestId(TESTIDS.pictionaryDrawingCanvas);
    const undo = this.page.getByTestId(TESTIDS.drawingToolbarUndoButton);
    await expect(undo).toBeEnabled();
    const before = await canvas.screenshot();
    await this.page.setViewportSize({ width: 844, height: 390 });
    await expect(frame).toHaveAttribute('data-arrangement', 'split');
    await this.expectTaskFitsViewport('drawing');
    await expect(undo).toBeEnabled();
    await this.page.setViewportSize({ width: 390, height: 844 });
    await expect(frame).toHaveAttribute('data-arrangement', 'column');
    await this.expectTaskFitsViewport('drawing');
    await expect(undo).toBeEnabled();
    await expect
      .poll(async () => (await canvas.screenshot()).equals(before), {
        message: 'stroke restored after rotation',
      })
      .toBe(true);
  }

  /** Require core task controls to fit without scrolling, including a reduced keyboard viewport. */
  async expectTaskFitsViewport(kind: 'prompt' | 'guess' | 'drawing'): Promise<void> {
    const media = this.page.getByTestId(
      kind === 'drawing' ? TESTIDS.pictionaryDrawingCanvas : TESTIDS.pictionaryDrawingImageButton,
    );
    const button = this.page.getByTestId(
      kind === 'drawing'
        ? TESTIDS.pictionaryDrawingSubmitButton
        : TESTIDS.pictionaryTextSubmitButton,
    );
    await expect(button).toBeInViewport({ ratio: 1 });
    if (kind !== 'drawing')
      await expect(this.page.getByTestId(TESTIDS.pictionaryTextInput)).toBeInViewport({ ratio: 1 });
    if (kind !== 'prompt') {
      await expect(media).toBeInViewport({ ratio: 1 });
      const bounds = await media.boundingBox();
      if (bounds === null) throw new Error('Task media layout is missing');
      const viewportHeight = await this.page.evaluate(() => window.innerHeight);
      expect(bounds.height).toBeGreaterThan(viewportHeight * MIN_TASK_MEDIA_VIEWPORT_FRACTION);
      expect(bounds.width / bounds.height).toBeCloseTo(4 / 3, 1);
    }
    expect(
      await this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
}
