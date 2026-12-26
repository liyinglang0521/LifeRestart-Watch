# 人生重开模拟器 · 小米 Vela / 红米手表手环版

一个运行在小米 Vela 设备上的《人生重开模拟器》开源改版，支持手表与手环，保留完整的事件、天赋、成就与角色数据，并针对小屏交互与低内存做了长期优化。

> 本仓库 Fork 自 [xiaowu8848/LifeRestart-Watch](https://github.com/xiaowu8848/LifeRestart-Watch)，遵循 MIT License。`main` 保留 v2.0.1 原版基线；改版在独立分支开发，不改动原有代码，方便对比与合并。

## 分支说明

| 分支 | 内容 | 源码位置 |
| --- | --- | --- |
| `main` | v2.0.1 原版基线 | `src/`（普通版 `com.dsh.liferestart`）、`AB/src/`（AB 版 `dsh.ab.lr`） |
| `feat/ab-beta-1.9.30` | AB 渠道 **Beta_1.9.30**（versionCode 89）九机型自适应改版 | `beta-1.9.30/`（完整 Vela 工程） |

对应改版已向上游提交 Pull Request：[xiaowu8848/LifeRestart-Watch#1](https://github.com/xiaowu8848/LifeRestart-Watch/pull/1)。

## Beta_1.9.30 改版亮点

- **九机型一个包**：小米手环 9 / 10 / 11、手环 9 Pro / 10 Pro、小米 Watch S4 / S5、REDMI Watch 5 / 6 自动适配，分胶囊屏、长矩形屏、圆形屏、方屏四套布局与安全区。
- **天赋不再冲突致死**：生而为男 / 生而为女等互斥天赋和平共存，照常出生、推进与生活。
- **修仙世家练气自然到老**：取消隐藏寿元上限，练气期可以一直玩到生命归零自然结算。
- **开挂更爽快**：支持一键全选天赋（199 个）与「一键7.8万」（五维与寿命 78000）。
- **自动播放**：3 秒一屏，当前屏超过 3 行文字自动 5 秒一屏。
- **快进与回看**：快进 5 / 10 年 1 秒内响应，顶部支持上一年 / 下一年逐岁回看（最多最近 16 年）。
- **更省内存**：最终包实测开局净增 1.24MB、推进 20 年后 1.41MB，连续 6 次读档漂移 0.08MB。
- **多存档与稳定性**：6 格自动存档、保存并退出、死亡删档；修复读档 / 加载 / 自动播放相关的退出与卡死问题，全套回归与九机型虚拟机测试通过。

完整改动见 [`beta-1.9.30/更新说明-Beta_1.9.30.md`](https://github.com/liyinglang0521/LifeRestart-Watch/blob/feat/ab-beta-1.9.30/beta-1.9.30/更新说明-Beta_1.9.30.md)。

## 目录结构（main）

- `src/`：v2.0.1 普通版快应用源码（`com.dsh.liferestart`）
- `AB/src/`：v2.0.1 AB 渠道源码（`dsh.ab.lr`）
- `tools/`：年龄池拆分脚本
- `test.cjs`：逐年读取与逻辑回归检查
- `LICENSE`：MIT 许可

改版分支的完整工程位于 `beta-1.9.30/`，包含 `src/`、`package.json`、`package-lock.json`、`README.md`、`还原报告.md` 与更新说明。

## 构建

### main 原版

```bash
npm install
npx aiot build --enable-protobuf
```

AB 版签名发布使用 `aiot release`，签名证书不包含在仓库中。

### Beta_1.9.30 改版

```bash
git clone -b feat/ab-beta-1.9.30 https://github.com/liyinglang0521/LifeRestart-Watch.git
cd LifeRestart-Watch/beta-1.9.30
npm install
npx aiot build
# 正式签名包（需自备 sign/release 签名证书）
npx aiot release
```

构建环境：`aiot-toolkit 2.0.5`，`manifest.json` 中 `designWidth = 432`、`deviceTypeList = ["watch", "band"]`。

## 验证

```bash
# main 原版
node test.cjs local-original/ages.txt
```

改版分支另附 9 机型模拟器功能测试、153 屏 UI 安全区渲染检查、内存实测与网页版 Chromium 冒烟测试，详见更新说明。

## 许可与致谢

- MIT License，详见 [LICENSE](LICENSE)。
- 原作：人生重开模拟器（VickScarlet/remake，MIT License）。
- Vela 原版基线：xiaowu8848/LifeRestart-Watch。
