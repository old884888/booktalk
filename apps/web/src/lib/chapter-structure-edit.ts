/**
 * 章节结构编辑（拆章 / 合章）的界面开关。
 *
 * 后端接口（`POST .../split`、`POST .../merge-next`）、core 纯函数和单测都还在，
 * 只是把界面入口关掉：目录行不出现「拆」，也就点不开拆分抽屉。
 * 想重新放出来，把这里改成 `true` —— 不要再另开一个开关，也不要散在组件里写死。
 */
export const STRUCTURE_EDIT_VISIBLE = false
