/**
 * 一局游戏的流程驱动
 *
 * 串联：抽天赋 -> 选天赋 -> 分配属性 -> 逐年推进 -> 总结
 * 逻辑对应原版 packages/core/src/game.ts。
 */

const engine = require('./engine.js')
const { pickWeight } = require('./util.js')

/** 游戏配置（对应原版 apps/web/src/config.ts） */
const CONFIG = {
  /** 天赋抽取个数 */
  pullCount: 10,
  /** 可锁定天赋数 */
  lockLimit: 1,
  /** 天赋选择数 */
  pickMax: 3,
  pickMin: 3,
  /** 基础属性点 */
  basePoints: 20,
  /** 单项属性上限 */
  allocLimit: 10,
  /** 默认初始快乐 */
  defaultSpirit: 5,
  /** 名人模式抽取个数 */
  charaCount: 3,
  /** 名人模式抽取权重切线 */
  charaKnife: 10
}

/** 空的存档 */
function createProfile() {
  return {
    times: 0,
    locked: null,
    talents: [],
    events: [],
    achievements: [],
    highest: null,
    lowest: null
  }
}

/** 抽天赋：返回 {talents, additionalPoints, chains} */
/**
 * 抽天赋（抽卡阶段）。
 *
 * 对应原版 core/talent.ts 的 pull()：**恰好抽出 pullCount 个**，
 * 不含盲盒替换。
 *
 * 注意不要在这里做盲盒替换 —— 原版把 replacement 放在玩家
 * **选定之后**（hooks/talent.ts 的 useTalentSubmit → pick(picked)）。
 * 如果在抽卡阶段就替换，页面上会多出几个天赋（11、12 个），
 * 与「10 连抽」的预期不符。
 */
function pullTalents(repo, profile) {
  const talents = repo.talents()
  const gradeMap = engine.buildGradeMap(talents)
  const pulled = engine.pullTalents(CONFIG.pullCount, profile, gradeMap, talents)
  return { talents: pulled }
}

/**
 * 对已选定的天赋做盲盒替换（确定阶段）。
 * 对应原版 core/game.ts 的 pick()：replacement 会**追加**天赋。
 */
function applyPick(repo, chosenIds) {
  const talents = repo.talents()
  const gradeMap = engine.buildGradeMap(talents)
  const rep = engine.applyReplacement(chosenIds, gradeMap, talents)
  const ap = engine.additionalPoints(rep.talents, talents)
  return {
    talents: rep.talents,
    chains: rep.chains,
    additionalPoints: ap
  }
}

/** 兼容旧调用：抽卡 + 立即替换（仅测试用，页面不应调用） */
function pickTalents(repo, profile) {
  const pulled = pullTalents(repo, profile)
  return applyPick(repo, pulled.talents)
}

/* ==================== 名人模式 ==================== */
/*
 * 对应原版 core/character.ts。
 *
 * 玩法：不抽天赋，改为抽「名人」——每个名人自带固定属性和固定天赋。
 * 抽 3 个选 1 个，「都不是」可重抽。
 * 抽满 UniqueLimit × charaCount 次后解锁「独一无二的我」（随机生成的角色）。
 */

/** 唯一角色的属性档位：0~10，两端权重低、中间高 */
const UNIQUE_PROP_WEIGHT = (function () {
  const out = []
  for (let i = 0; i <= 10; i++) out.push([i, Math.min(i + 1, 10 - i + 1)])
  return out
})()

/** 唯一角色的天赋个数：1~5，同样是中间高两端低 */
const UNIQUE_TALENT_WEIGHT = (function () {
  const out = []
  for (let i = 1; i <= 5; i++) out.push([i, Math.min(i, 6 - i)])
  return out
})()

/**
 * 从权重表里抽一个值。
 * 表是 [[值, 权重], ...]，和原版 pickWeight 的入参一致。
 */
function pickWeighted(list, rng) {
  if (!list || !list.length) return null
  let total = 0
  for (let i = 0; i < list.length; i++) total += list[i][1]
  if (total <= 0) return list[0][0]
  let mark = (rng || Math.random)() * total
  for (let i = 0; i < list.length; i++) {
    mark -= list[i][1]
    if (mark < 0) return list[i][0]
  }
  return list[list.length - 1][0]
}

/**
 * 计算每个名人的抽取权重。
 *
 * 对应原版 character.ts 的 deriveWeightMap：
 *   max  = 已抽到次数最多的那个名人的次数
 *   base = times - knife * floor((times - max) / knife) || 1
 *   权重 = base - 该名人已抽到的次数
 *
 * 效果：抽得越多，没抽到过的名人权重越高，保证 100 个名人被均匀抽完，
 * 而不是反复抽到同几个。
 */
function deriveWeightMap(counter, times, knife) {
  let max = 0
  const ids = Object.keys(counter)
  for (let i = 0; i < ids.length; i++) {
    if (counter[ids[i]] > max) max = counter[ids[i]]
  }
  const k = knife || 1
  let base = times - k * Math.floor((times - max) / k)
  if (!base) base = 1
  const map = {}
  const chars = AllChars
  for (let i = 0; i < chars.length; i++) {
    const id = chars[i]
    map[id] = base - (counter[id] || 0)
  }
  return map
}

/** 名人 id 列表（模块内缓存，避免每次遍历对象键） */
let AllChars = []

/**
 * 抽名人。
 *
 * @param {Object} repo
 * @param {Object} tms   {times, drawns}  累计抽取次数与每个名人被抽到的次数
 * @param {number} count 本次抽几个
 * @returns {Object} {characters: [id...], times: {times, drawns}}
 */
function pullChara(repo, tms, count) {
  const raw = repo.characters()
  AllChars = Object.keys(raw)
  const state = tms || { times: 0, drawns: {} }
  const drawns = Object.assign({}, state.drawns || {})
  const knife = CONFIG.charaKnife
  const n = count === undefined ? CONFIG.charaCount : count

  const picked = []
  for (let i = 0; i < n; i++) {
    const map = deriveWeightMap(drawns, state.times + i, knife)
    // 同一批内不重复
    for (let k = 0; k < picked.length; k++) delete map[picked[k]]
    // 转成 [[id, 权重]] 再抽
    const list = []
    const mapIds = Object.keys(map)
    for (let k = 0; k < mapIds.length; k++) {
      if (map[mapIds[k]] > 0) list.push([mapIds[k], map[mapIds[k]]])
    }
    const id = pickWeighted(list)
    if (id === null) break
    picked.push(id)
    drawns[id] = (drawns[id] || 0) + 1
  }

  return {
    characters: picked,
    times: { times: state.times + n, drawns: drawns }
  }
}

/**
 * 随机生成一个「独一无二的我」。
 *
 * 对应原版 character.ts 的 uniqueGenerate：
 * 四项属性各自从 0~10 的权重表里抽，天赋个数从 1~5 抽，
 * 然后随机挑这么多个**非专属**天赋（专属天赋抽不到）。
 */
function uniqueGenerate(repo) {
  const property = {
    CHR: pickWeighted(UNIQUE_PROP_WEIGHT),
    INT: pickWeighted(UNIQUE_PROP_WEIGHT),
    STR: pickWeighted(UNIQUE_PROP_WEIGHT),
    MNY: pickWeighted(UNIQUE_PROP_WEIGHT)
  }
  const talents = repo.talents()
  const ids = Object.keys(talents)
  let count = pickWeighted(UNIQUE_TALENT_WEIGHT) || 0
  const picked = []
  let guard = 0
  while (count > 0 && guard < 5000) {
    guard++
    const id = ids[Math.floor(Math.random() * ids.length)]
    if (!id) break
    if (picked.indexOf(id) >= 0) continue
    if (talents[id].exclusive) continue
    picked.push(id)
    count--
  }
  return { property: property, talent: picked }
}

/**
 * 把名人（或唯一角色）转成本局的起始配置。
 *
 * 对应原版 startChara / startUnique：
 * 属性直接用名人自带的，天赋也用自带的，**不给属性分配点**。
 */
function startChara(repo, id) {
  const raw = repo.characters()
  const c = raw[id]
  if (!c) return null
  const p = c.p || {}
  return {
    alloc: {
      charm: p.CHR || 0,
      intelligence: p.INT || 0,
      strength: p.STR || 0,
      money: p.MNY || 0,
      spirit: CONFIG.defaultSpirit
    },
    talents: (c.t || []).slice(),
    name: c.n || ''
  }
}

/** 唯一角色转成本局配置 */
function startUnique(repo, unique) {
  const p = (unique && unique.property) || {}
  return {
    alloc: {
      charm: p.CHR || 0,
      intelligence: p.INT || 0,
      strength: p.STR || 0,
      money: p.MNY || 0,
      spirit: CONFIG.defaultSpirit
    },
    talents: ((unique && unique.talent) || []).slice(),
    name: '独一无二的我'
  }
}

/**
 * 开始游戏。
 * @param {Object} repo
 * @param {Object} profile
 * @param {Object} alloc   已分配的属性 {charm,intelligence,strength,money,spirit}
 * @param {Array}  talentIds 选中的天赋 ID
 * @returns {Object} {state, achievements, alloc}
 */
function startGame(repo, profile, alloc, talentIds) {
  const talents = repo.talents()
  // 天赋带来的额外点数已经体现在 alloc 里（由 UI 层处理），这里只补默认快乐
  const fullAlloc = {
    charm: alloc.charm,
    intelligence: alloc.intelligence,
    strength: alloc.strength,
    money: alloc.money,
    spirit: alloc.spirit === undefined ? CONFIG.defaultSpirit : alloc.spirit
  }
  let state = engine.createState(fullAlloc, talentIds, fullAlloc.spirit)

  // 开局成就判定
  const r = engine.triggerAchievements('START', state, profile, repo.achievements(), repo.achievementsByOpportunity('START'))
  return { state: r.state, achievements: r.triggers, alloc: fullAlloc }
}

/**
 * 推进一年。
 * @returns {Object} {state, age, events, talents, achievements, end}
 */
function nextYear(repo, state, profile, age, yearPool) {
  // 年龄 +1
  // 所有可变字段都必须拷贝。
  // 原来直接引用 state.events / achievements / talentTriggers，
  // 导致临时 state 与上一年的 state 共享同一批数组，
  // 后续 push 会污染历史状态 —— 实测表现是「每年应当 +1 条事件记录，
  // 实际却时多时少（6~10 波动）」，并让事件重复抽取的概率高出数倍。
  let s = {
    props: engine.propsEffect(state.props, { age: 1 }),
    life: state.life,
    talents: state.talents.slice(),
    events: state.events.slice(),
    achievements: state.achievements.slice(),
    talentTriggers: Object.assign({}, state.talentTriggers)
  }
  const curAge = s.props.current.age

  // 1. 天赋触发
  const tr = engine.triggerTalents(s, profile, repo.talents())
  s = tr.state

  // 2. 选择事件。
  // 走 repo.pickFromPool 流式挑选：全程只遍历池字符串，不构造候选数组。
  // 原实现会把整个池解析成上万个 [id,weight] 小数组再过滤，
  // 在手表上是 OOM 关机的主因（见 repo.js 的说明）。
  const events = repo.events()
  // flatState 只构建一次：pickFromPool 会为池里每个候选调用 accept，
  // 若每次重建 25 字段的 flatState，一个池就产生几十个临时对象。
  const flat = engine.createFlatState(s, profile)
  const accept = function (id) {
    return engine.checkEvent(id, s, profile, events, flat)
  }
  let eventId = repo.pickFromPool(curAge, accept, Math.random, yearPool)
  if (eventId === null) eventId = 10000 // 兜底：死亡事件

  // 3. 触发事件
  const er = engine.triggerEvent(eventId, s, profile, events)
  s = er.state

  // 4. 成就判定
  const ar = engine.triggerAchievements('TRAJECTORY', s, profile, repo.achievements(), repo.achievementsByOpportunity('TRAJECTORY'))
  s = ar.state

  return {
    state: s,
    age: curAge,
    events: er.triggers,
    talents: tr.triggers,
    achievements: ar.triggers,
    end: s.life < 1
  }
}

/** 结算 */
function finishGame(repo, state, profile) {
  const ar = engine.triggerAchievements('SUMMARY', state, profile, repo.achievements(), repo.achievementsByOpportunity('SUMMARY'))
  return {
    state: ar.state,
    summary: engine.summary(ar.state),
    achievements: ar.triggers
  }
}

/** 结束：合并进存档 */
function endGame(repo, state, profile, locked) {
  const ar = engine.triggerAchievements('END', state, profile, repo.achievements(), repo.achievementsByOpportunity('END'))
  const s = ar.state
  const highest = s.props.highest
  const lowest = s.props.lowest
  const nextProfile = {
    times: profile.times + 1,
    locked: locked || null,
    talents: union(profile.talents, s.talents),
    events: union(profile.events, s.events),
    achievements: union(profile.achievements, s.achievements),
    highest: profile.highest ? maxProps(highest, profile.highest) : highest,
    lowest: profile.lowest ? minProps(lowest, profile.lowest) : lowest
  }
  return { profile: nextProfile, achievements: ar.triggers }
}

function union(a, b) {
  const out = a.slice()
  for (let i = 0; i < b.length; i++) {
    if (out.indexOf(b[i]) < 0) out.push(b[i])
  }
  return out
}

function maxProps(a, b) {
  const out = {}
  const keys = Object.keys(a)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    out[k] = Math.max(a[k], b[k] === undefined ? a[k] : b[k])
  }
  return out
}

function minProps(a, b) {
  const out = {}
  const keys = Object.keys(a)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    out[k] = Math.min(a[k], b[k] === undefined ? a[k] : b[k])
  }
  return out
}

module.exports = {
  CONFIG: CONFIG,
  createProfile: createProfile,
  pullTalents: pullTalents,
  applyPick: applyPick,
  pickTalents: pickTalents,
  startGame: startGame,
  nextYear: nextYear,
  finishGame: finishGame,
  endGame: endGame,
  /* 名人模式 */
  pullChara: pullChara,
  uniqueGenerate: uniqueGenerate,
  startChara: startChara,
  startUnique: startUnique
}
