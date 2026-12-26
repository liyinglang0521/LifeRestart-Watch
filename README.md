# 人生重开模拟器（Xiaomi Vela）

小米 Vela 手表端「人生重开模拟器」源码，支持 Redmi Watch 6 与手环设备。

- 普通版包名：`com.dsh.liferestart`
- AstroBox AB 版包名：`dsh.ab.lr`
- 当前版本：v2.0.1
- 逐年读取年龄事件池，降低开局内存峰值
- 使用 Vela 原生组件：按钮、开关、进度条、滚动容器
- 包含完整游戏事件、天赋、成就与角色数据

## 目录

- `src/`：普通版快应用源码
- `AB/src/`：AB 渠道源码
- `tools/`：年龄池拆分脚本
- `test.cjs`：逐年读取和逻辑回归检查

## 构建

安装依赖后执行：

```bash
npm install
npx aiot build --enable-protobuf
```

AB 版使用 `aiot release`，发布签名不包含在仓库中。

## 验证

```bash
node test.cjs local-original/ages.txt
```

## 许可

MIT License，详见 [LICENSE](LICENSE)。
