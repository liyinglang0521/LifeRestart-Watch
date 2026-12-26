/**
 * 诊断辅助
 *
 * 手表上没有控制台可看，页面一旦抛异常就会「闪一下退回上一页」，
 * 完全看不出原因。这里提供两件事：
 *
 *   1. record() —— 把最近一次错误写进 storage，下次进首页时可见
 *   2. 供页面用 try/catch 包裹关键初始化逻辑
 */

const storage = require('@system.storage')

const KEY_LAST_ERROR = 'lr_last_error'

/** 记录一条错误信息（页面标签 + 详细内容） */
function record(tag, err) {
  let msg = ''
  if (err) {
    msg = (err.message || String(err))
    if (err.stack) msg = msg + ' | ' + String(err.stack).slice(0, 200)
  }
  const entry = {
    tag: tag,
    msg: msg,
    at: Date.now()
  }
  try {
    storage.set({
      key: KEY_LAST_ERROR,
      value: JSON.stringify(entry),
      success: function () {},
      fail: function () {}
    })
  } catch (e) { /* 记录失败不能再抛 */ }
  return entry
}

/** 读取最近一次错误 */
function lastError(onDone) {
  storage.get({
    key: KEY_LAST_ERROR,
    success: function (data) {
      let d = null
      if (data) {
        try { d = JSON.parse(data) } catch (e) { d = null }
      }
      onDone(d)
    },
    fail: function () { onDone(null) }
  })
}

function clearLastError() {
  storage.delete({
    key: KEY_LAST_ERROR,
    success: function () {},
    fail: function () {}
  })
}

/**
 * 包住一段初始化逻辑，出错时记录并回调失败。
 * @param {string} tag 用于标识出错位置
 * @param {Function} fn 要执行的函数，返回 true 表示成功
 * @param {Function} onFail 失败回调 (errEntry)
 */
function guard(tag, fn, onFail) {
  try {
    const ok = fn()
    if (ok === false) {
      const e = record(tag, new Error('返回 false'))
      if (onFail) onFail(e)
      return false
    }
    return true
  } catch (e) {
    const entry = record(tag, e)
    if (onFail) onFail(entry)
    return false
  }
}

module.exports = {
  KEY_LAST_ERROR: KEY_LAST_ERROR,
  record: record,
  lastError: lastError,
  clearLastError: clearLastError,
  guard: guard
}
