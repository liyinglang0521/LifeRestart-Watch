/**
 * 包内资源加载
 *
 * Vela 的 file.readText 支持包内绝对路径（以 / 开头），
 * 但读取 .json 会返回 202 invalid file type，因此数据资源统一用 .txt 扩展名，
 * 读出来后自行 JSON.parse。
 *
 * 数据量较大（合计约 630KB），为避免进页面就卡住，
 * 采用「按需 + 缓存」策略：
 *   - 天赋/成就/名人：开局时一次性读入（约 40KB）
 *   - 年龄表：开局读池编号索引，每次推进只读当年池
 */

const file = require('@system.file')

const DIR = '/resources/'

/** 已加载缓存 */
const cache = {}

/**
 * 读取并解析一个数据文件。
 * @param {string} name 不带扩展名的文件名
 * @param {Function} onDone 回调 (data|null, errInfo)
 *        errInfo 形如 { name, code, uri, msg }
 */
function load(name, onDone, keep = true) {
  if (keep && cache[name]) {
    // 已缓存：同步回调也要放到下一个事件循环，避免调用方时序错乱
    setTimeout(function () { onDone(cache[name]) }, 0)
    return
  }
  const uri = DIR + name + '.txt'
  file.readText({
    uri: uri,
    success: function (data) {
      let parsed = null
      if (data && typeof data.text === 'string') {
        try {
          parsed = JSON.parse(data.text)
        } catch (e) {
          onDone(null, { name: name, uri: uri, code: 'parse', msg: e.message || String(e) })
          return
        }
      }
      if (parsed !== null && keep) cache[name] = parsed
      onDone(parsed, parsed !== null ? null : { name: name, uri: uri, code: 'empty' })
    },
    fail: function (data, code) {
      // data 是错误信息字符串，code 是错误码
      onDone(null, {
        name: name,
        uri: uri,
        code: code,
        msg: typeof data === 'string' ? data : ''
      })
    }
  })
}

/**
 * 加载多个文件。
 *
 * **串行**读取，一次只读一个。
 *
 * 原来是并发发起全部读取，结果是四个 readText 的字符串在同一时刻
 * 都处于存活状态（合计约 700KB），加上各自的解析结果，进入生涯页的
 * 瞬间内存峰值会明显抬高 —— 手表会因此触发保护性关机。
 * 串行加载让每个文件读完、解析完、字符串释放掉之后才开始下一个，
 * 峰值只取决于最大的那一个文件。
 */
function loadAll(names, onDone) {
  const out = {}
  let failed = null
  let i = 0

  function step() {
    if (i >= names.length) {
      onDone(failed ? null : out, failed)
      return
    }
    const name = names[i++]
    load(name, function (data, err) {
      if (data) out[name] = data
      else if (!failed) failed = err || { name: name }
      // 让出一帧再读下一个：给运行时的 GC 一个回收上一个字符串的机会
      setTimeout(step, 0)
    })
  }

  if (names.length === 0) { onDone(out); return }
  step()
}

/** 把错误信息拼成一行可读文本，用于界面上展示 */
function describeError(err) {
  if (!err) return '未知错误'
  let s = (err.name || '?') + ' @ ' + (err.uri || '?') + ' code=' + (err.code === undefined ? '?' : err.code)
  if (err.msg) s = s + ' ' + err.msg
  return s
}

/** 是否已全部加载 */
function isLoaded(names) {
  for (let i = 0; i < names.length; i++) {
    if (!cache[names[i]]) return false
  }
  return true
}

function clear() {
  const keys = Object.keys(cache)
  for (let i = 0; i < keys.length; i++) delete cache[keys[i]]
}

/**
 * 释放指定的数据。
 *
 * 手表内存紧张，ages 与 events 是最大的两块（解析后长期驻留）。
 * 本局结束后调用释放，避免它们在内存里一直占着；
 * 下次需要时会自动重新读取。
 */
function release(names) {
  if (!names) { clear(); return }
  for (let i = 0; i < names.length; i++) {
    delete cache[names[i]]
  }
}

// 同一个池可被不同年龄引用，但每次只读一个，不缓存。
function loadYearPool(index, age, onDone) {
  const id = index.a[age] === undefined ? index.a[index.maxAge] : index.a[age]
  if (!Number.isInteger(id) || id < 0) {
    onDone(null, { name: 'age-index', code: 'invalid-pool', msg: 'age=' + age })
    return
  }
  load('age-pools/' + id, function (pool, err) {
    if (typeof pool === 'string') onDone(pool, null)
    else onDone(null, err || { name: 'age-pools/' + id, code: 'invalid-pool' })
  }, false)
}

module.exports = {
  loadYearPool: loadYearPool,
  DIR: DIR,
  load: load,
  describeError: describeError,
  loadAll: loadAll,
  isLoaded: isLoaded,
  clear: clear,
  release: release
}
