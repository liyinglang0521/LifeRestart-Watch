/**
 * 应用设置（偏好项）。
 *
 * 目前存三项：
 *   keepScreenOn  屏幕常亮（实际生效在 app.ux，那里是应用级入口）
 *   vibrateOn     振动反馈
 *   autoPlay      自动播放
 *
 * 单独放一个 key，不和存档（profile）混在一起 ——
 * 重置存档时设置应该保留。
 */
const storage = require('@system.storage')
const vibrator = require('@system.vibrator')

const KEY = 'lr_prefs'

const DEFAULTS = {
  keepScreenOn: false,
  vibrateOn: true,
  autoPlay: true
}

/**
 * 设置的内存快照（**每个页面上下文各有一份**）。
 *
 * 为什么需要它：设置是异步读的，而振动要在点下去的那一刻同步震。
 * 每个页面点击时都去异步 storage.get 一次不现实（会延迟、会重复读），
 * 所以进页面时读一次，把结果留在内存里，之后本页面内同步取用。
 *
 * ⚠️ 关键：Vela 的每个页面是**独立的 JS 上下文**，模块级变量
 * 不跨页面共享。所以 app.ux 里建立的那份快照，life.ux 是看不到的
 * —— 各页面必须自己调 prepare() 读一次。
 * 之前只在 app.ux 读，导致 pv 页面里 cached 一直是 null，
 * 开关关掉了照样震。
 */
let cached = null

/**
 * 同步振动。
 *
 * 全应用唯一的振动入口。所有页面原本各自直接调
 * vibrator.vibrate()，压根不看设置 —— 表现就是设置里那个
 * 「振动反馈」开关拨了没用，关了照样震。
 *
 * 现在统一走这里：开关关着就什么都不做。
 * 快照还没建立时按「开启」处理，避免启动瞬间该震的不震。
 *
 * @param {string} mode 'short' | 'long'
 */
function vibrate(mode) {
  if (cached && cached.vibrateOn === false) return
  try {
    vibrator.vibrate({ mode: mode || 'short' })
  } catch (e) { /* 设备不支持振动就忽略 */ }
}

/**
 * 页面初始化时调一次，把本页面的设置快照建起来。
 * 读完之后本页面内所有 prefs.vibrate() 都能同步拿到正确开关。
 */
function prepare() {
  load(function () {})
}

/**
 * 读设置（异步回调）。
 *
 * 注意 storage.get 的 success 回调直接把存储的字符串当参数传进来，
 * 不是 {value: ...} 对象 —— 这一点必须和 session.js 的 loadProfile 一致。
 * 之前这里写成 data.value，导致永远解析出 {}、每次都回默认值，
 * 表现就是「设置改完退出重进就变原样」。
 */
function load(cb) {
  storage.get({
    key: KEY,
    success: function (data) {
      let p = null
      if (data) {
        try { p = JSON.parse(data) } catch (e) { p = null }
      }
      cached = normalize(p)
      cb(cached)
    },
    fail: function () {
      cached = normalize(null)
      cb(cached)
    }
  })
}

/** 把读到的原始对象补齐成完整设置（缺字段用默认值） */
function normalize(p) {
  const src = (p && typeof p === 'object') ? p : {}
  return {
    keepScreenOn: src.keepScreenOn === true,
    vibrateOn: src.vibrateOn !== false,
    autoPlay: src.autoPlay !== false
  }
}

/**
 * 写设置（局部更新）。
 * 传进来的字段覆盖旧值，没传的保持不动。
 */
function save(patch, onDone) {
  load(function (cur) {
    const next = {
      keepScreenOn: patch.keepScreenOn !== undefined ? patch.keepScreenOn : cur.keepScreenOn,
      vibrateOn: patch.vibrateOn !== undefined ? patch.vibrateOn : cur.vibrateOn,
      autoPlay: patch.autoPlay !== undefined ? patch.autoPlay : cur.autoPlay
    }
    // 先更新内存快照：开关一拨，后面所有振动立刻按新值走，
    // 不用等写盘回调
    cached = next
    storage.set({
      key: KEY,
      value: JSON.stringify(next),
      success: function () { if (onDone) onDone(true) },
      fail: function () { if (onDone) onDone(false) }
    })
  })
}

export default {
  KEY,
  DEFAULTS,
  load,
  save,
  vibrate,
  prepare
}
