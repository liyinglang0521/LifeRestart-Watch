/**
 * 游戏核心引擎
 *
 * 移植自 VickScarlet/remake 的 packages/core（MIT）。
 * 保持数值公式、触发顺序与判定逻辑完全一致，
 * 差异仅在于：不引入 immer（Vela 无该库），改用显式拷贝。
 *
 * 五维属性：颜值 CHR / 智力 INT / 体质 STR / 家境 MNY / 快乐 SPR
 */

const { check } = require('./condition.js')
const { pick, pickWeight, sum } = require('./util.js')

/** 天赋抽取基础概率（白/蓝/紫/橙） */
const PULL_RATE_BASE = [[0, 889], [1, 100], [2, 10], [3, 1]]

/** 属性评级线（用于成就与概率加成判定） */
const JUDGE_LINE = {
  age: [0, 1, 10, 18, 40, 60, 70, 80, 90, 95, 100, 500],
  summary: [0, 41, 50, 60, 80, 100, 110, 120],
  times: [0, 10, 30, 50, 70, 100],
  achievements: [0, 10, 30, 50, 70, 100],
  charm: [0, 1, 2, 4, 7, 9, 11],
  money: [0, 1, 2, 4, 7, 9, 11],
  spirit: [0, 1, 2, 4, 7, 9, 11],
  intelligence: [0, 1, 2, 4, 7, 9, 11, 21, 131, 501],
  strength: [0, 1, 2, 4, 7, 9, 11, 21, 101, 401, 1001, 2001],
  talent: [0, 30, 60, 90],
  event: [0, 20, 40, 60]
}

/** 取属性评级序号 */
function judge(key, value) {
  const arr = JUDGE_LINE[key]
  if (!arr) return 0
  for (let i = arr.length - 1; i >= 0; i--) {
    if (value >= arr[i]) return i
  }
  return 0
}

/**
 * 属性稀有度等级线（对应原版 apps/web/src/config.ts 的 JudgeGradeMap）。
 *
 * 每一项是「评级序号 -> 稀有度」的阈值：
 *   0 普通(灰) 1 稀有(蓝) 2 史诗(紫) 3 传说(橙)
 * 用来决定结算页每个维度用什么颜色显示。
 */
const JUDGE_GRADE = {
  age: [0, 5, 7, 9],
  summary: [0, 4, 5, 6],
  times: [0, 1, 3, 5],
  achievements: [0, 1, 3, 5],
  charm: [0, 4, 5, 6],
  money: [0, 4, 5, 6],
  spirit: [0, 4, 5, 6],
  intelligence: [0, 4, 5, 6],
  strength: [0, 4, 5, 6],
  talent: [0, 1, 2, 3],
  event: [0, 1, 2, 3]
}

/** 由评级序号取稀有度（对应原版 judgeGrade） */
function judgeGrade(key, level) {
  const arr = JUDGE_GRADE[key]
  if (!arr) return 0
  for (let i = arr.length - 1; i >= 0; i--) {
    if (level >= arr[i]) return i
  }
  return 0
}

/** 由属性值直接取稀有度（对应原版 judgeGradeByValue） */
function judgeGradeByValue(key, value) {
  return judgeGrade(key, judge(key, value))
}

/** 拷贝属性对象 */
function cloneProps(p) {
  return {
    age: p.age, charm: p.charm, intelligence: p.intelligence,
    strength: p.strength, money: p.money, spirit: p.spirit
  }
}

function cloneHL(hlp) {
  return {
    current: cloneProps(hlp.current),
    highest: cloneProps(hlp.highest),
    lowest: cloneProps(hlp.lowest)
  }
}

function createProperties(alloc) {
  return {
    charm: alloc.charm, intelligence: alloc.intelligence,
    strength: alloc.strength, money: alloc.money,
    spirit: alloc.spirit, age: -1
  }
}

function createHLProperties(alloc) {
  const current = createProperties(alloc)
  return {
    current: current,
    highest: cloneProps(current),
    lowest: cloneProps(current)
  }
}

/** 创建一局初始状态 */
function createState(alloc, talents, defaultSpirit) {
  const allocWithSpirit = {
    charm: alloc.charm,
    intelligence: alloc.intelligence,
    strength: alloc.strength,
    money: alloc.money,
    spirit: defaultSpirit === undefined ? alloc.spirit : defaultSpirit
  }
  return {
    props: createHLProperties(allocWithSpirit),
    life: 1,
    talents: talents || [],
    events: [],
    achievements: [],
    talentTriggers: {}
  }
}

/** 属性增减：同步更新 current / highest / lowest */
/** 属性键列表提到模块级，避免每次调用重建数组 */
const PROP_KEYS = ['age', 'charm', 'intelligence', 'strength', 'money', 'spirit']

function propsEffect(hlp, effect) {
  const next = cloneHL(hlp)
  const keys = PROP_KEYS
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    if (effect[key] === undefined) continue
    next.current[key] += effect[key]
    if (next.current[key] > next.highest[key]) next.highest[key] = next.current[key]
    if (next.current[key] < next.lowest[key]) next.lowest[key] = next.current[key]
  }
  return next
}

/** 结算分数：最高属性和 * 2 + 最高年龄 / 2 */
function summary(state) {
  const h = state.props.highest
  const s = h.charm + h.intelligence + h.strength + h.money + h.spirit
  return Math.floor(s * 2 + h.age / 2)
}

/** 构造扁平属性快照，供条件引擎使用 */
function createFlatState(state, profile) {
  const p = state.props.current
  const h = state.props.highest
  const l = state.props.lowest
  const flat = {
    AGE: p.age, CHR: p.charm, INT: p.intelligence,
    STR: p.strength, MNY: p.money, SPR: p.spirit,
    HAGE: h.age, HCHR: h.charm, HINT: h.intelligence,
    HSTR: h.strength, HMNY: h.money, HSPR: h.spirit,
    LAGE: l.age, LCHR: l.charm, LINT: l.intelligence,
    LSTR: l.strength, LMNY: l.money, LSPR: l.spirit,
    LIF: state.life,
    TLT: state.talents,
    EVT: state.events,
    TMS: profile.times,
    AEVT: profile.events,
    ATLT: profile.talents,
    AACH: profile.achievements,
    SUM: summary(state)
  }
  // 注：曾试过把 SUM 改成 getter 惰性求值，实测反而让内存峰值从
  // 2.35MB 涨到 7.0MB —— 每个 flat 都建一份属性描述符，开销远大于
  // 省下的那次计算。改回直接求值（summary 只是几次加法）。
  return flat
}

/* ============================ 天赋 ============================ */

/** 按稀有度分组（排除专属天赋） */
function buildGradeMap(talents) {
  const map = { 0: [], 1: [], 2: [], 3: [] }
  const ids = Object.keys(talents)
  for (let i = 0; i < ids.length; i++) {
    const t = talents[ids[i]]
    if (t.exclusive) continue
    if (map[t.grade]) map[t.grade].push(t.id)
  }
  return map
}

/** 计算本次抽取的各稀有度权重（含历史次数 / 成就加成） */
function talentRate(profile) {
  const rate = { 0: 1, 1: 1, 2: 1, 3: 1 }
  // 重开次数提升紫色概率
  const timesLevel = judge('times', profile.times)
  rate[2] = rate[2] * (timesLevel + 1)
  // 成就数量提升橙色概率
  const achLevel = judge('achievements', profile.achievements.length)
  rate[3] = rate[3] * (achLevel + 1)
  // 乘上基础概率
  const out = []
  for (let g = 0; g < 4; g++) {
    out.push([g, Math.max(PULL_RATE_BASE[g][1] * rate[g], 0)])
  }
  return out
}

/** 抽取 count 个天赋 */
function pullTalents(count, profile, gradeMap, talents) {
  const rate = talentRate(profile)
  const result = []
  const map = {
    0: gradeMap[0].slice(), 1: gradeMap[1].slice(),
    2: gradeMap[2].slice(), 3: gradeMap[3].slice()
  }
  // 锁定天赋优先
  if (profile.locked && profile.locked.length) {
    for (let i = 0; i < profile.locked.length; i++) {
      const t = profile.locked[i]
      if (result.length >= count) return result
      result.push(t)
      const g = talents[t].grade
      const idx = map[g].indexOf(t)
      if (idx >= 0) map[g].splice(idx, 1)
    }
  }
  for (let i = count - result.length; i > 0; i--) {
    const grade = pickWeight(rate)
    if (grade === null) continue
    const set = map[grade]
    if (!set || set.length === 0) continue
    const id = pick(set)
    result.push(id)
    set.splice(set.indexOf(id), 1)
  }
  return result
}

/** 判断两个天赋是否互斥 */
function isExcluded(talent, list, talents) {
  const t = talents[talent]
  const ex = t && t.exclude
  for (let i = 0; i < list.length; i++) {
    const other = list[i]
    if (ex) {
      for (let k = 0; k < ex.length; k++) if (other == ex[k]) return other
    }
    const ot = talents[other]
    const rev = ot && ot.exclude
    if (rev) {
      for (let k = 0; k < rev.length; k++) if (talent == rev[k]) return other
    }
  }
  return null
}

/** 天赋盲盒的链式替换 */
function chainReplace(t, ts, gradeMap, talents) {
  const td = talents[t]
  const r = td && td.replacement
  if (!r) return null
  let picked = null
  if (r.talent) {
    const filtered = []
    for (let i = 0; i < r.talent.length; i++) {
      const id = r.talent[i][0]
      if (ts.indexOf(id) >= 0) continue
      if (isExcluded(id, ts, talents) !== null) continue
      filtered.push(r.talent[i])
    }
    picked = pickWeight(filtered)
  } else if (r.grade !== undefined && r.grade !== null) {
    const pool = gradeMap[r.grade] || []
    const filtered = []
    for (let i = 0; i < pool.length; i++) {
      const id = pool[i]
      if (ts.indexOf(id) >= 0) continue
      if (isExcluded(id, ts, talents) !== null) continue
      filtered.push(id)
    }
    picked = pick(filtered)
  }
  if (!picked) return null
  const nts = ts.slice()
  nts.push(picked)
  const next = chainReplace(picked, nts, gradeMap, talents)
  if (next) return [picked].concat(next)
  return [picked]
}

/** 处理盲盒替换，返回 {talents, chains} */
function applyReplacement(list, gradeMap, talents) {
  const set = list.slice()
  const chains = {}
  for (let i = 0; i < list.length; i++) {
    const talent = list[i]
    const chain = chainReplace(talent, set, gradeMap, talents)
    if (!chain) continue
    chains[talent] = chain
    for (let k = 0; k < chain.length; k++) set.push(chain[k])
  }
  return { talents: set, chains: chains }
}

/** 统计天赋带来的额外属性点 */
function additionalPoints(list, talents) {
  const source = []
  let total = 0
  for (let i = 0; i < list.length; i++) {
    const t = talents[list[i]]
    if (!t || !t.points) continue
    source.push({ talent: list[i], points: t.points })
    total += t.points
  }
  return { source: source, points: total }
}

/** 每回合触发天赋效果 */
function triggerTalents(state, profile, talents) {
  const flat = createFlatState(state, profile)
  const triggers = []
  for (let i = 0; i < state.talents.length; i++) {
    const id = state.talents[i]
    const t = talents[id]
    if (!t) continue
    const used = state.talentTriggers[id] || 0
    if (used >= t.max) continue
    if (t.condition && !check(flat, t.condition)) continue
    triggers.push(id)
  }
  if (triggers.length === 0) return { state: state, triggers: [] }

  const next = {
    props: cloneHL(state.props),
    life: state.life,
    talents: state.talents.slice(),
    events: state.events.slice(),
    achievements: state.achievements.slice(),
    talentTriggers: Object.assign({}, state.talentTriggers)
  }
  const RND_KEYS = ['money', 'strength', 'intelligence', 'charm', 'spirit']
  for (let i = 0; i < triggers.length; i++) {
    const id = triggers[i]
    next.talentTriggers[id] = (next.talentTriggers[id] || 0) + 1
    const effect = talents[id].effect
    if (!effect) continue
    const pe = {}
    if (effect.CHR) pe.charm = effect.CHR
    if (effect.INT) pe.intelligence = effect.INT
    if (effect.STR) pe.strength = effect.STR
    if (effect.MNY) pe.money = effect.MNY
    if (effect.SPR) pe.spirit = effect.SPR
    if (effect.RND) {
      const key = pick(RND_KEYS)
      pe[key] = (pe[key] || 0) || effect.RND
    }
    next.props = propsEffect(next.props, pe)
  }
  return { state: next, triggers: triggers }
}

/* ============================ 事件 ============================ */

/**
 * 取一个事件对象。
 * 事件表可能是惰性访问器（带 get 方法），也可能是普通对象，
 * 两种形态都要能取到，避免依赖 Proxy 是否存在。
 */
function getEvent(events, id) {
  if (!events) return null
  if (typeof events.get === 'function') return events.get(id)
  return events[id] || null
}

/**
 * 事件是否可被随机到。
 *
 * 内存优化：flat 可以外部传入复用。
 * pickFromPool 会为池里每个候选调用本函数，若每次都重建
 * 含 25 个字段的 flatState，一个池就产生几十个临时对象 ——
 * 这是年间推进时垃圾量最大的来源。调用方现在构建一次即可。
 */
function checkEvent(eventId, state, profile, events, flat) {
  const e = getEvent(events, eventId)
  if (!e) return false
  if (e.NoRandom) return false
  const f = flat || createFlatState(state, profile)
  if (e.exclude && check(f, e.exclude)) return false
  if (e.include) return check(f, e.include)
  return true
}

/** 触发事件（含分支递归） */
function triggerEvent(eventId, state, profile, events) {
  const e = getEvent(events, eventId)
  const next = {
    props: cloneHL(state.props),
    life: state.life,
    talents: state.talents.slice(),
    events: state.events.slice(),
    achievements: state.achievements.slice(),
    talentTriggers: Object.assign({}, state.talentTriggers)
  }
  if (next.events.indexOf(eventId) < 0) next.events.push(eventId)

  const effect = e && e.effect
  if (effect) {
    if (effect.LIF) next.life += effect.LIF
    const pe = {}
    if (effect.CHR) pe.charm = effect.CHR
    if (effect.INT) pe.intelligence = effect.INT
    if (effect.STR) pe.strength = effect.STR
    if (effect.MNY) pe.money = effect.MNY
    if (effect.SPR) pe.spirit = effect.SPR
    /*
     * AGE：直接改年龄。
     *
     * 之前这里漏了 AGE，只有 LIF/CHR/INT/STR/MNY/SPR 六项。
     * 数据里用到 AGE 的事件不多，但有一个很关键：
     *   20409「你没有扛过这一劫。灵魂碎片侥幸逃出，你转世重生了。」
     *         效果 {"STR":-1000,"AGE":-500}
     * 它是天赋「转世重修」(1134) 的渡劫失败分支。
     *
     * AGE 被丢掉之后，年龄停在 500 岁不动，于是：
     *   500 岁 -> 渡劫 -> 第一重雷失败 -> 转世重生(STR-1000)
     *   明年还是 500 岁 -> 又抽到同一个池 -> 又渡劫 -> 又第一重雷……
     * 表现就是「每一年都提示转世重生、体质年年掉 1000、就是不死」。
     */
    if (effect.AGE) pe.age = effect.AGE
    next.props = propsEffect(next.props, pe)
  }

  let triggers = [eventId]
  if (e && e.branch) {
    const flat = createFlatState(next, profile)
    for (let i = 0; i < e.branch.length; i++) {
      const b = e.branch[i]
      if (check(flat, b.condition)) {
        const r = triggerEvent(b.event, next, profile, events)
        return { state: r.state, triggers: triggers.concat(r.triggers) }
      }
    }
  }
  return { state: next, triggers: triggers }
}

/* ============================ 成就 ============================ */

/**
 * 成就判定。
 *
 * @param {Array} list 该时机的成就列表（由调用方从
 *        repo.achievementsByOpportunity() 取，已按时机预分组）。
 *        传对象表也兼容（会就地遍历），但那样每年要多跑近 90% 的无用循环。
 */
function triggerAchievements(opportunity, state, profile, achievements, list) {
  const flat = createFlatState(state, profile)
  const triggers = []
  // 优先用预分组的列表
  let arr = list
  if (!arr) {
    arr = []
    const ids = Object.keys(achievements || {})
    for (let i = 0; i < ids.length; i++) {
      const a = achievements[ids[i]]
      if (a.opportunity === opportunity) arr.push(a)
    }
  }
  for (let i = 0; i < arr.length; i++) {
    const a = arr[i]
    if (state.achievements.indexOf(a.id) >= 0) continue
    if (profile.achievements.indexOf(a.id) >= 0) continue
    if (check(flat, a.condition)) triggers.push(a.id)
  }
  if (triggers.length === 0) return { state: state, triggers: [] }
  const next = {
    props: state.props,
    life: state.life,
    talents: state.talents,
    events: state.events,
    achievements: state.achievements.concat(triggers),
    talentTriggers: state.talentTriggers
  }
  return { state: next, triggers: triggers }
}

module.exports = {
  PULL_RATE_BASE: PULL_RATE_BASE,
  JUDGE_LINE: JUDGE_LINE,
  judge: judge,
  JUDGE_GRADE: JUDGE_GRADE,
  judgeGrade: judgeGrade,
  judgeGradeByValue: judgeGradeByValue,
  createState: createState,
  createFlatState: createFlatState,
  propsEffect: propsEffect,
  summary: summary,
  buildGradeMap: buildGradeMap,
  pullTalents: pullTalents,
  applyReplacement: applyReplacement,
  additionalPoints: additionalPoints,
  triggerTalents: triggerTalents,
  checkEvent: checkEvent,
  triggerEvent: triggerEvent,
  triggerAchievements: triggerAchievements,
  cloneHL: cloneHL
}
