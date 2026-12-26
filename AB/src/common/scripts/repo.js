/**
 * 游戏数据加载与查询
 *
 * 数据由 tools/pack-data.js 从原版 remake 的 JSON 打包而来，
 * 以紧凑格式存放在 common/data/*.json。
 *
 * 这里负责解析回引擎需要的数据结构，并提供查询接口。
 */

/** 权重单字符编码表（与 tools/pack-data.js 保持一致） */
const WEIGHT_DECODE = {
  a: 1, b: 10, c: 100, d: 1000, e: 10000,
  f: 100000, g: 1000000, h: 10000000, i: 100000000,
  j: 2, k: 3, l: 4, m: 5, n: 50, o: 500, p: 5000,
  q: 20, r: 200, s: 2000, t: 30, u: 300, v: 40, w: 400,
  x: 15, y: 25
}

/**
 * 解析一个事件对，形如 `10001` 或 `10001c`（c=100）或 `10001*7`。
 * 返回 [事件ID, 权重]
 *
 * 后缀可能是单个字典字母或 `*数字`；ID 本身全是数字，
 * 因此从第 2 个字符起找第一个非数字字符即为分隔点。
 */
function decodePair(str) {
  let cut = -1
  for (let i = 1; i < str.length; i++) {
    const ch = str.charAt(i)
    if (ch < '0' || ch > '9') { cut = i; break }
  }
  if (cut < 0) return [Number(str), 1]
  const id = Number(str.substring(0, cut))
  const suffix = str.substring(cut)
  if (suffix.charAt(0) === '*') return [id, Number(suffix.substring(1))]
  const w = WEIGHT_DECODE[suffix]
  return [id, w === undefined ? 1 : w]
}

/**
 * 解析一个年龄池字符串为分层的事件数组。
 * 层间用 `|` 分隔，层内用 `,` 分隔。
 * 返回 [[[id, weight], ...], ...]
 */
function decodePool(str) {
  if (!str) return [[]]
  const levels = str.split('|')
  const out = []
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i]
    if (lv === '') { out.push([]); continue }
    const parts = lv.split(',')
    const level = []
    for (let k = 0; k < parts.length; k++) {
      level.push(decodePair(parts[k]))
    }
    out.push(level)
  }
  return out
}

/**
 * 把打包的事件元数据字符串展开成引擎用的对象。
 * 字段之间用 \u0001 分隔，首字母标识类型（详见 tools/pack-data.js）。
 */
function expandPackedEvent(id, text, meta) {
  const e = { id: id, event: text, grade: 0 }
  if (!meta) return e
  const parts = meta.split('\u0001')
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (!p) continue
    const tag = p.charAt(0)
    const rest = p.substring(1)
    if (tag === 'g') e.grade = Number(rest) || 0
    else if (tag === 'p') e.postEvent = rest
    else if (tag === 'f') { try { e.effect = JSON.parse(rest) } catch (err) {} }
    else if (tag === 'n') e.NoRandom = true
    else if (tag === 'i') e.include = rest
    else if (tag === 'x') e.exclude = rest
    else if (tag === 'm') e.format = true
    else if (tag === 'b') {
      e.branch = []
      const bs = rest.split('~')
      for (let j = 0; j < bs.length; j++) {
        const pos = bs[j].lastIndexOf(':')
        e.branch.push({
          condition: bs[j].substring(0, pos),
          event: Number(bs[j].substring(pos + 1))
        })
      }
    }
  }
  return e
}

/** 事件字段短名 -> 引擎字段名 */
function expandEvent(raw) {
  const e = {
    id: raw.id,
    event: raw.e,
    grade: raw.g || 0
  }
  if (raw.p) e.postEvent = raw.p
  if (raw.f) e.effect = raw.f
  if (raw.n) e.NoRandom = true
  if (raw.i) e.include = raw.i
  if (raw.x) e.exclude = raw.x
  if (raw.m) e.format = true
  if (raw.b) {
    e.branch = []
    for (let i = 0; i < raw.b.length; i++) {
      const s = raw.b[i]
      const pos = s.lastIndexOf(':')
      e.branch.push({
        condition: s.substring(0, pos),
        event: Number(s.substring(pos + 1))
      })
    }
  }
  return e
}

function expandTalent(id, raw) {
  const t = {
    id: id,
    name: raw.n,
    description: raw.d,
    grade: raw.g,
    max: raw.m
  }
  if (raw.c) t.condition = raw.c
  if (raw.f) t.effect = raw.f
  if (raw.e) t.exclusive = true
  if (raw.p) t.points = raw.p
  if (raw.x) t.exclude = raw.x
  if (raw.r) {
    t.replacement = {}
    if (raw.r.t) t.replacement.talent = raw.r.t
    if (raw.r.g !== undefined) t.replacement.grade = raw.r.g
  }
  return t
}

function expandAchievement(id, raw) {
  const a = {
    id: id,
    name: raw.n,
    description: raw.d,
    grade: raw.g,
    condition: raw.c,
    opportunity: raw.o
  }
  if (raw.h) a.hide = true
  return a
}

/**
 * 数据仓库。
 *
 * 支持分阶段注入数据：首页只加载天赋+成就（约 30KB）用于抽卡，
 * 进入生涯前再加载事件表与年龄表（约 590KB，最大的一块）。
 * 未注入的部分查询时返回空，不会抛异常。
 */
function createRepo(bundle) {
  const repo = {
    _raw: bundle || {},
    _events: null,
    _talents: null,
    _achievements: null,
    _poolCache: {}
  }

  /** 补充数据（可多次调用，后到的覆盖先到的） */
  repo.inject = function (more) {
    if (!more) return
    const keys = Object.keys(more)
    for (let i = 0; i < keys.length; i++) {
      repo._raw[keys[i]] = more[keys[i]]
    }
    // 已展开的缓存需要失效
    if (more.events) repo._events = null
    if (more.talents) repo._talents = null
    if (more.achievements) { repo._achievements = null; repo._achByOp = null }
    if (more.ages) repo._poolCache = {}
  }

  repo.hasEvents = function () {
    return !!repo._raw.events
  }

  repo.hasAges = function () {
    return !!repo._raw.ages
  }

  /**
   * 事件表。
   *
   * 内存优化：不为 1720 个事件建任何索引结构。
   * 原先一次性展开全部事件要 684KB；改用 defineProperty 建惰性索引仍要 356KB。
   * 现在改为「查到时才展开 + 小容量缓存」，只用几十个事件时开销可忽略。
   *
   * 返回一个带 get(id) 的访问器；同时也支持 events[id] 直接取值
   * （后者通过 Proxy 实现，若运行时不支持则回退到 get）。
   */
  /**
   * 事件表访问器。
   *
   * 数据有两种可能格式：
   *   1. 平行数组 { i:[id...], t:[文本...], m:[元数据...] } —— 当前格式。
   *      拆成三个数组而不是 1720 个对象，解析后只需 3 个数组的开销，
   *      而不是每个事件一个对象（实测每对象约 267 字节，1720 个就是数百 KB）。
   *   2. 旧的对象表 { id: {e,g,p,...} } —— 兼容早期数据与测试。
   *
   * 无论哪种格式，取到的事件对象都会缓存（上限 64 条），
   * 避免同一事件被反复构造。
   */
  repo.events = function () {
    if (repo._events) return repo._events
    const raw = repo._raw.events || {}
    const packed = !!(raw && raw.i && raw.t)
    const src = packed ? null : raw

    // 平行数组格式：建一次 ID -> 下标 的映射，之后 O(1) 定位
    let indexOf = null
    if (packed) {
      indexOf = {}
      for (let k = 0; k < raw.i.length; k++) indexOf[raw.i[k]] = k
    }

    const CACHE_MAX = 64
    const cache = {}
    const order = []

    const accessor = {
      get: function (id) {
        let e = cache[id]
        if (e !== undefined) return e
        let built = null
        if (packed) {
          const k = indexOf[id]
          if (k === undefined) return null
          built = expandPackedEvent(id, raw.t[k], raw.m[k])
        } else {
          const r = src[id]
          if (!r) return null
          built = expandEvent(r)
        }
        cache[id] = built
        order.push(id)
        if (order.length > CACHE_MAX) {
          const drop = order.splice(0, CACHE_MAX >> 2)
          for (let i = 0; i < drop.length; i++) delete cache[drop[i]]
        }
        return built
      },
      has: function (id) {
        if (packed) return indexOf[id] !== undefined
        return !!src[id]
      },
      ids: function () {
        if (packed) return raw.i.slice()
        return Object.keys(src)
      },
      count: function () {
        return packed ? raw.i.length : Object.keys(src).length
      },
      expandedCount: function () { return Object.keys(cache).length },
      release: function () {
        const ks = Object.keys(cache)
        for (let i = 0; i < ks.length; i++) delete cache[ks[i]]
      }
    }

    // 兼容 events[id] 这种下标写法
    try {
      if (typeof Proxy === 'function') {
        repo._events = new Proxy(accessor, {
          get: function (t, k) {
            if (k in t) return t[k]
            if (typeof k === 'string' && /^\d+$/.test(k)) return accessor.get(Number(k))
            return undefined
          }
        })
      } else {
        repo._events = accessor
      }
    } catch (e) {
      repo._events = accessor
    }
    return repo._events
  }


  /** 已展开的事件个数（用于观察内存行为） */
  repo.expandedEventCount = function () {
    const ev = repo._events
    if (!ev) return 0
    return ev.expandedCount ? ev.expandedCount() : 0
  }

  /** 释放已展开的事件缓存 */
  repo.releaseEvents = function () {
    const ev = repo._events
    if (ev && ev.release) ev.release()
  }

  repo.talents = function () {
    if (repo._talents) return repo._talents
    const raw = repo._raw.talents
    if (!raw) return {}
    const out = {}
    const ids = Object.keys(raw)
    for (let i = 0; i < ids.length; i++) {
      out[ids[i]] = expandTalent(Number(ids[i]), raw[ids[i]])
    }
    repo._talents = out
    return out
  }

  repo.achievements = function () {
    if (repo._achievements) return repo._achievements
    const raw = repo._raw.achievements
    if (!raw) return {}
    const out = {}
    const ids = Object.keys(raw)
    for (let i = 0; i < ids.length; i++) {
      out[ids[i]] = expandAchievement(Number(ids[i]), raw[ids[i]])
    }
    repo._achievements = out
    return out
  }

  /**
   * 按触发时机分组的成就列表（带缓存）。
   *
   * 成就判定每年都要跑一次，而 TRAJECTORY 时机的成就有 149 个、
   * 其余时机合计才 16 个。原来的实现每次都遍历全部 165 个再判断
   * 「时机是否匹配」，等于白跑 88% 的循环。
   * 预分组之后，每年只需遍历该时机的成就。
   */
  repo.achievementsByOpportunity = function (opportunity) {
    if (!repo._achByOp) {
      const all = repo.achievements()
      const map = {}
      const ids = Object.keys(all)
      for (let i = 0; i < ids.length; i++) {
        const a = all[ids[i]]
        const op = a.opportunity || 'TRAJECTORY'
        if (!map[op]) map[op] = []
        map[op].push(a)
      }
      repo._achByOp = map
    }
    return repo._achByOp[opportunity] || []
  }

  repo.characters = function () {
    return repo._raw.characters || {}
  }

  /**
   * 取某个年龄的事件池字符串（不做解析）。
   *
   * 数据可能是**分片结构**（parts 数组，按需加载），也可能是旧的
   * 整表结构（p/a），两种都要支持。
   *
   * 注意这里**不缓存解析结果**。原本的实现会把整个池解析成
   * 42312 个 [id, weight] 小数组并全部缓存，在 Vela 的 JS 引擎上
   * 这一项就占 3.19MB，是手表被 OOM 关机的主因。
   * 现在只返回原始字符串，由 pickFromPool 流式挑选。
   */
  /**
   * 取某个年龄的事件池字符串（不做解析）。
   *
   * 返回的字符串由 pickFromPool 流式处理，**不缓存解析结果**：
   * 原本把每个池解析成 [id, weight] 数组并全部缓存，全量是 42312 个
   * 小数组（实测 3.19MB），是手表 OOM 关机的主因之一。
   */
  repo.poolString = function (age) {
    const a = repo._raw.ages
    if (!a || !a.p) return ''
    let idx = a.a[age]
    if (idx === undefined) idx = a.a[a.maxAge === undefined ? 500 : a.maxAge]
    if (idx === undefined) return ''
    return a.p[idx] || ''
  }

  
  
  
  /**
   * 从某个年龄的事件池里挑一个事件 ID。
   *
   * 全程只遍历字符串，不构造数组：
   * 逐层扫描，**每层只要有可选项就重新抽一次**，最后一层的结果胜出。
   * 这与原版 game.ts 的语义一致（那里 for 循环没有 break）：
   *
   *     for (const level of events) {
   *         const filtered = level.filter(...)
   *         if (filtered.length < 1) continue
   *         event = pickWeight(filtered, rng)   // 覆盖前一层的结果
   *     }
   *
   * 层级数组是「高层级在前」，所以实际效果是高优先级事件胜出。
   * 每层分两趟：先累加总权重，再按随机落点定位，避免建候选数组。
   *
   * @param {number} age
   * @param {Function} accept 判定函数 (eventId) => boolean
   * @param {Function} rand   () => [0,1)
   * @returns {number|null}
   */
  /**
   * 从某个年龄的事件池里挑一个事件 ID。
   *
   * 全程只遍历字符串，不构造候选数组。
   *
   * **层级优先级**：取「第一个有可选项的层」就定案（命中即停）。
   * 数据里数组索引越小优先级越高：索引 0 通常是天赋专属剧情，
   * 索引 1 是条件优先事件（如 0 岁的「胎死腹中」），最后是常规事件。
   *
   * **性能**：单趟扫描 + 蓄水池抽样。
   * 原来是「先扫一遍累加权重、再扫一遍按落点定位」，同一层里
   * 每个候选要 decodePair + 条件判定两次。而一层的候选常有 100~300 个
   * （最多 312 个），等于每年白做一倍的工作。
   * 改成单趟：边扫边用蓄水池算法决定选谁，扫完即得结果。
   *
   * @param {number} age
   * @param {Function} accept 判定函数 (eventId) => boolean
   * @param {Function} rand   () => [0,1)
   * @returns {number|null}
   */
  repo.pickFromPool = function (age, accept, rand, yearPool) {
    const str = typeof yearPool === 'string' ? yearPool : repo.poolString(age)
    if (!str) return null
    const levels = str.split('|')
    let picked = null

    for (let L = 0; L < levels.length; L++) {
      const lv = levels[L]
      if (!lv) continue

      // 单趟扫描 + 蓄水池抽样：
      // 维护「已见可选项的总权重 total」与「当前选中的 id/它的累计边界 mark」。
      // 每遇到一个可选项，就以 w/(total+w) 的概率替换它。
      let total = 0
      let chosen = -1
      let chosenAt = 0
      let start = 0
      while (start <= lv.length) {
        let end = lv.indexOf(',', start)
        if (end < 0) end = lv.length
        if (end > start) {
          const pair = decodePair(lv.substring(start, end))
          if (accept(pair[0])) {
            const w = pair[1]
            total += w
            if (chosen < 0 || rand() * total < w) {
              chosen = pair[0]
              chosenAt = total
            }
          }
        }
        start = end + 1
      }

      if (chosen < 0) continue   // 这一层没有可选项，看下一层
      picked = chosen
      break                      // 命中即停：层级优先，不往下覆盖
    }
    levels.length = 0
    return picked
  }

  /** 取某个年龄的事件池（分层数组）。仅测试用，运行时不调用。 */
  repo.agePool = function (age) {
    const str = repo.poolString(age)
    return str ? decodePool(str) : [[]]
  }

  /** 最大年龄 */
  repo.maxAge = function () {
    const a = repo._raw.ages
    if (!a || !a.a) return 500
    let max = 0
    const keys = Object.keys(a.a)
    for (let i = 0; i < keys.length; i++) {
      const n = Number(keys[i])
      if (n > max) max = n
    }
    return max
  }

  return repo
}

module.exports = {
  WEIGHT_DECODE: WEIGHT_DECODE,
  decodePair: decodePair,
  decodePool: decodePool,
  expandEvent: expandEvent,
  expandPackedEvent: expandPackedEvent,
  expandTalent: expandTalent,
  createRepo: createRepo
}
