# P-DRAWING 绘画归档与点播

- 适用：绘画任务的快照、PNG、附件及复盘；游戏保留预留、提交、阶段和读权限。
- 约束：同一份最终元素，1024×768 白底。v1 最多 2000 个元素、单笔 4096 点、累计 50000 点和 50000 个填充矩形、1 MiB；不截断，超限只交 PNG。回放根据顺序重建，不是真实录屏。
- 实现：[快照](../../packages/web/src/features/drawing/model/useSeatDrawingDraft.ts)、[归档](../../packages/web/src/features/drawing/services/drawingArchive.ts)、[附件](../../packages/api-worker/src/platform/room/mediaReplay.ts)、[点播](../../packages/web/src/features/room/review/components/ReviewDrawingPlayback.tsx)。
- 验证：[浏览器颜色对照](../../e2e/helpers/drawing.ts)。排查先锁定同房间实例、同局同作品版本，逐段核对画布位置和颜色、上传与读取 PNG 字节、玩家与访客实际显示。元素数不等于可见笔数。不要记录原画、笔迹、答案或令牌。
- 决策：[ADR-012](../adr/ADR-012.md)。
