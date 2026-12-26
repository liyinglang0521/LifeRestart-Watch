/**
 * 跨页面数据传递
 *
 * Vela 的页面可能运行在各自独立的 JS 上下文里，模块级单例并不保证被共享，
 * 因此这里不做「内存单例」，而是两层方案：
 *
 *   1. 小数据（选择结果、本局状态）通过 router.push 的 params 传递，
 *      接收端直接以 this.xxx 读取（官方 dice 示例即此用法）
 *   2. 需要跨页共享的稍大数据（本局状态、记录）暂存到 @system.storage，
 *      用固定的 key 读写，避免依赖模块实例
 *
 * 存档则持久化在 @system.storage 中。
 */

const storage = require('@system.storage')
const game = require('./game.js')

const KEY_PROFILE = 'lr_profile'
const KEY_SETTINGS = 'lr_settings'
/** 本局运行时状态的暂存键（跨页面传递，局结束后清掉） */
const KEY_RUN = 'lr_run'

/**
 * 已加载好的游戏数据（内存态，不进 storage）。
 *
 * 分配页点「开始人生」时加载，生涯页直接取用 —— 这样进入生涯页
 * 不需要再做任何读取与解析，避免页面切换瞬间的内存峰值。
 */
let repoData = null

function setRepoData(data) { repoData = data }
function takeRepoData() { return repoData }
function clearRepoData() { repoData = null }

/* ---------------- 本局运行状态 ---------------- */

/**
 * 暂存本局运行状态。
 * @param {Object} data {alloc, chosen, extraPoints, records, state, age}
 * @param {Function} onDone
 */
function saveRun(data, onDone) {
  storage.set({
    key: KEY_RUN,
    value: JSON.stringify(data || {}),
    success: function () { if (onDone) onDone(true) },
    fail: function () { if (onDone) onDone(false) }
  })
}

function loadRun(onDone) {
  storage.get({
    key: KEY_RUN,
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

function clearRun(onDone) {
  storage.delete({
    key: KEY_RUN,
    success: function () { if (onDone) onDone(true) },
    fail: function () { if (onDone) onDone(false) }
  })
}

/* ---------------- 存档 ---------------- */

function normalizeProfile(p) {
  const base = game.createProfile()
  if (!p || typeof p !== 'object') return base
  return {
    times: typeof p.times === 'number' ? p.times : 0,
    locked: Array.isArray(p.locked) ? p.locked : null,
    talents: Array.isArray(p.talents) ? p.talents : [],
    events: Array.isArray(p.events) ? p.events : [],
    achievements: Array.isArray(p.achievements) ? p.achievements : [],
    highest: p.highest || null,
    lowest: p.lowest || null
  }
}

function loadProfile(onDone) {
  storage.get({
    key: KEY_PROFILE,
    success: function (data) {
      let p = null
      if (data) {
        try { p = JSON.parse(data) } catch (e) { p = null }
      }
      onDone(normalizeProfile(p))
    },
    fail: function () {
      onDone(normalizeProfile(null))
    }
  })
}

function saveProfile(profile, onDone) {
  storage.set({
    key: KEY_PROFILE,
    value: JSON.stringify(profile),
    success: function () { if (onDone) onDone(true) },
    fail: function () { if (onDone) onDone(false) }
  })
}

function resetProfile(onDone) {
  storage.delete({
    key: KEY_PROFILE,
    success: function () { if (onDone) onDone(true) },
    fail: function () { if (onDone) onDone(false) }
  })
}

module.exports = {
  KEY_RUN: KEY_RUN,
  setRepoData: setRepoData,
  takeRepoData: takeRepoData,
  clearRepoData: clearRepoData,
  saveRun: saveRun,
  loadRun: loadRun,
  clearRun: clearRun,
  loadProfile: loadProfile,
  saveProfile: saveProfile,
  resetProfile: resetProfile,
  normalizeProfile: normalizeProfile
}
