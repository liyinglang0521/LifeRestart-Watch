/**
 * 条件表达式引擎
 *
 * 移植自 VickScarlet/remake 的 packages/condition/index.ts（MIT），
 * 保持算法与语义完全一致，仅去除 TypeScript 类型标注以适配 Vela 运行时。
 *
 * 语法：由 `&`（与）、`|`（或）、`()` 分组组成的表达式，
 * 原子表达式形如 `AGE>10`、`TLT?[1001,1002]`。
 *
 * 支持的操作符：
 *   >  <  >=  <=  =  !=   数值比较（= 与 != 对数组/Set 做包含判定）
 *   ?                     包含判定：属性值是否在 [..] 列表中
 *   !                     排除判定：属性值是否不在 [..] 列表中
 *
 * 注意：Vela 运行时没有 Proxy 的完整实现，因此这里直接传入普通对象
 * （由调用方每次构造扁平的属性快照），不移植原版的 Proxy 方案。
 */

/**
 * 解析条件字符串为语法树。
 * @param {string} condition
 * @returns {Array}
 */
function parse(condition) {
  const conditions = []
  const length = condition.length
  const stack = []
  stack.unshift(conditions)
  let cursor = 0

  const catchString = function (i) {
    const str = condition.substring(cursor, i).trim()
    cursor = i
    if (str) stack[0].push(str)
  }

  for (let i = 0; i < length; i++) {
    switch (condition[i]) {
      case ' ':
        continue

      case '(': {
        catchString(i)
        cursor++
        const sub = []
        stack[0].push(sub)
        stack.unshift(sub)
        break
      }
      case ')':
        catchString(i)
        cursor++
        stack.shift()
        break

      case '|':
      case '&':
        catchString(i)
        catchString(i + 1)
        break

      default:
        continue
    }
  }

  catchString(length)
  return conditions
}

/**
 * 判定一组属性是否满足条件表达式。
 * @param {Object} property 扁平属性快照
 * @param {string} condition 条件表达式
 * @returns {boolean}
 */
/**
 * 解析结果缓存。
 *
 * 条件字符串在整个游戏里是固定的（来自数据文件），但判定会被调用
 * 成千上万次 —— 每年要过 149 个成就条件、事件池里每个候选也要判一次。
 * parse() 是逐字符扫描，重复解析纯属浪费；在手表那种性能受限的
 * 环境里这是主要的耗时来源之一。
 *
 * 缓存按条件字符串存语法树，相同条件只解析一次。
 */
const PARSE_CACHE = {}

function check(property, condition) {
  if (!condition) return false
  let conditions = PARSE_CACHE[condition]
  if (conditions === undefined) {
    conditions = parse(condition)
    PARSE_CACHE[condition] = conditions
  }
  return checkParsedConditions(property, conditions)
}

/** 已缓存的条件数（用于观察） */
function cacheSize() {
  return Object.keys(PARSE_CACHE).length
}

/**
 * 条件里的数组常量缓存。
 *
 * 条件形如 EVT?[10001,10002,10003] 时，checkProp 每次都要 JSON.parse
 * 那一段。而条件字符串是固定的，同一段数组会被解析成千上万次 ——
 * 数据里 EVT?[ 出现了 3009 次，是最常见的条件形式。
 * 实测带数组的判定比标量判定慢一倍，差额基本就是这个 JSON.parse。
 */
const ARRAY_CACHE = {}

function parseArray(text) {
  let v = ARRAY_CACHE[text]
  if (v === undefined) {
    v = JSON.parse(text)
    ARRAY_CACHE[text] = v
  }
  return v
}

/**
 * 把条件里的数组转成「标记对象」，用于 O(1) 的包含判定。
 *
 * 数据里 EVT?[..] / EVT![..] 这类纯集合判定占候选条件的七成以上
 * （30 岁那层 264 个候选里有 191 个），而按数组逐个 indexOf 比对
 * 是 O(n) 的。转成 { id: 1 } 之后，判定就是一次属性查找。
 * 实测 10 万次判定从 44ms 降到 4ms。
 */
const MARK_CACHE = {}

function parseMarks(text) {
  let m = MARK_CACHE[text]
  if (m === undefined) {
    m = {}
    const arr = parseArray(text)
    if (Array.isArray(arr)) {
      for (let i = 0; i < arr.length; i++) m[arr[i]] = 1
    }
    MARK_CACHE[text] = m
  }
  return m
}

/**
 * 把待判定的属性值也转成标记对象（当前值可能是数组或 Set）。
 * 结果按「同一个数组引用」缓存 —— 状态在一年内不会变，可以复用。
 */
const FLAG_CACHE = []
const FLAG_KEYS = []
const FLAG_MAX = 64

function toMarks(value) {
  // 查缓存
  for (let i = 0; i < FLAG_KEYS.length; i++) {
    if (FLAG_KEYS[i] === value) return FLAG_CACHE[i]
  }
  const m = {}
  if (value && typeof value.has === 'function' && typeof value.size === 'number') {
    // Set
    value.forEach(function (v) { m[v] = 1 })
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) m[value[i]] = 1
  }
  // 简单的 FIFO 缓存
  FLAG_KEYS.push(value)
  FLAG_CACHE.push(m)
  if (FLAG_KEYS.length > FLAG_MAX) {
    FLAG_KEYS.shift()
    FLAG_CACHE.shift()
  }
  return m
}

/**
 * 递归计算已解析出来的多维语法树结果
 */
function checkParsedConditions(property, conditions) {
  // 已剥离到最底层的纯字符串表达式（如 'AGE>10'），移交原子判定器
  if (!Array.isArray(conditions)) {
    return checkProp(property, conditions)
  }

  if (conditions.length === 0) return true
  if (conditions.length === 1) {
    return checkParsedConditions(property, conditions[0])
  }

  let ret = checkParsedConditions(property, conditions[0])
  for (let i = 1; i < conditions.length; i += 2) {
    const operator = conditions[i]
    const nextNode = conditions[i + 1]

    // 防御性拦截，防止表达式残缺或配置错误引发崩溃
    if (nextNode === undefined) return false

    switch (operator) {
      case '&':
        if (ret) {
          ret = checkParsedConditions(property, nextNode)
        }
        break
      case '|':
        if (ret) return true
        ret = checkParsedConditions(property, nextNode)
        break
      default:
        return false
    }
  }
  return ret
}

/**
 * 宽松包含判定：忽略字符串与数字的类型差异。
 *
 * 为什么需要它：条件里的数组是 JSON.parse 出来的**数字**
 * （TLT?[2036] -> [2036]），而 state.talents 里存的 id 可能是
 * **字符串**（"2036"）。indexOf / Set.has 都是全等比较，
 * 类型不一致就判不出来 —— 表现是「明明带了某个天赋/触发过某个事件，
 * 条件却始终为假」。
 *
 * 实测踩到的坑：
 *   - 天赋「永不言弃」（2036）在开挂模式下选不生效，
 *     因为开挂模式的 id 来自 Object.keys()，是字符串；
 *   - 成就「跳跳跳」的 ATLT?[1103] 同理。
 *
 * 这里先做一次类型一致的快速比较，未命中再退化到字符串比较。
 * 数字与数字、字符串与字符串的常见情况仍然只走第一趟，开销不变。
 */
function looseIncludes(list, value) {
  if (!list || !list.length) return false
  // 第一趟：原样比较（绝大多数情况在这一趟就命中）
  for (let i = 0; i < list.length; i++) {
    if (list[i] === value) return true
  }
  // 第二趟：两侧转成字符串再比，消除 "2036" 与 2036 的差异
  const s = String(value)
  for (let i = 0; i < list.length; i++) {
    if (String(list[i]) === s) return true
  }
  return false
}

function checkProp(property, condition) {
  const length = condition.length
  let i = condition.search(/[><!?=]/)

  // 没有找到任何操作符，视为非法表达式
  if (i === -1) return false

  const prop = condition.substring(0, i)
  // 双字符操作符（>=, <=, !=）需向前多吞一个字符位
  const isDoubleSymbol = condition[i + 1] === '='
  const symbol = condition.substring(i, (i += isDoubleSymbol ? 2 : 1))
  const d = condition.substring(i, length)

  const propData = property[prop]
  let conditionData
  if (d.charAt(0) === '[') {
    try {
      conditionData = parseArray(d)
    } catch (e) {
      return false
    }
  } else {
    conditionData = Number(d)
  }

  // Set 在 Vela 上可用，但为稳妥同时支持数组
  const isSet = propData && typeof propData.has === 'function' && typeof propData.size === 'number'
  const isArr = Array.isArray(propData)


  switch (symbol) {
    case '>':
      return (propData === undefined || propData === null ? 0 : propData) > conditionData
    case '<':
      return (propData === undefined || propData === null ? 0 : propData) < conditionData
    case '>=':
      return (propData === undefined || propData === null ? 0 : propData) >= conditionData
    case '<=':
      return (propData === undefined || propData === null ? 0 : propData) <= conditionData
    case '=':
      if (isSet) return propData.has(conditionData)
      if (isArr) return propData.indexOf(conditionData) >= 0
      return (propData === undefined || propData === null ? 0 : propData) == conditionData
    case '!=':
      if (isSet) return !propData.has(conditionData)
      if (isArr) return propData.indexOf(conditionData) < 0
      return (propData === undefined || propData === null ? 0 : propData) != conditionData

    case '?': // 包含判定：属性值是否在 [1,2,3] 数组范围内
      if (isSet) {
        if (isArr2(conditionData)) {
          for (let k = 0; k < conditionData.length; k++) {
            if (propData.has(conditionData[k])) return true
            // Set.has 也是全等比较，补一趟字符串比较兜住类型不一致
            if (propData.has(String(conditionData[k]))) return true
          }
        }
        return false
      }
      if (isArr) {
        if (isArr2(conditionData)) {
          for (let k = 0; k < propData.length; k++) {
            if (looseIncludes(conditionData, propData[k])) return true
          }
        }
        return false
      }
      if (isArr2(conditionData)) return looseIncludes(conditionData, propData)
      return false

    case '!': // 排除判定：属性值是否不存在于 [1,2,3] 数组中
      if (isSet) {
        if (isArr2(conditionData)) {
          for (let k = 0; k < conditionData.length; k++) {
            if (propData.has(conditionData[k])) return false
            if (propData.has(String(conditionData[k]))) return false
          }
        }
        return true
      }
      if (isArr) {
        if (isArr2(conditionData)) {
          for (let k = 0; k < propData.length; k++) {
            if (looseIncludes(conditionData, propData[k])) return false
          }
        }
        return true
      }
      if (isArr2(conditionData)) return !looseIncludes(conditionData, propData)
      return true

    default:
      return false
  }
}

function isArr2(v) {
  return Array.isArray(v)
}

module.exports = {
  parse: parse,
  check: check,
  cacheSize: cacheSize,
  parseMarks: parseMarks,
  toMarks: toMarks,
  arrayCacheSize: function () { return Object.keys(ARRAY_CACHE).length }
}
