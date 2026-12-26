/**
 * 基础工具与随机数
 *
 * 移植自 VickScarlet/remake 的 packages/vitex/index.ts（MIT）。
 * 去除 TS 泛型与可选 rng 参数（Vela 侧统一用 Math.random）。
 */

/** [0, max] 闭区间整数 */
function random(max, min) {
  if (max === undefined) max = 1
  if (min === undefined) min = 0
  if (max < min) {
    const t = max
    max = min
    min = t
  }
  return Math.floor(Math.random() * (max - min + 1)) + min
}

/** 等概率取一个元素 */
function pick(items) {
  if (!items || items.length === 0) return null
  return items[random(items.length - 1, 0)]
}

/**
 * 按权重取一个元素。
 * items 形如 [[item, weight], ...]
 */
function pickWeight(items) {
  if (!items || items.length === 0) return null
  let totalWeight = 0
  for (let i = 0; i < items.length; i++) totalWeight += items[i][1]
  if (totalWeight <= 0) return null
  let mark = random(totalWeight - 1, 0)
  for (let i = 0; i < items.length; i++) {
    const w = items[i][1]
    if (mark < w) return items[i][0]
    mark -= w
  }
  return null
}

function sum(arr) {
  let s = 0
  for (let i = 0; i < arr.length; i++) s += arr[i]
  return s
}

/** 洗牌（返回新数组） */
function shuffle(array) {
  const result = array.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = random(i, 0)
    const temp = result[i]
    result[i] = result[j]
    result[j] = temp
  }
  return result
}

/** 把 {name} 占位符替换为取值函数给出的内容 */
function format(str, getValueFn) {
  if (!str) return ''
  return str.replace(/\{([^}]+)\}/g, function (match, fieldName) {
    const value = getValueFn(fieldName)
    if (value === undefined || value === null) return match
    return String(value)
  })
}

module.exports = {
  random: random,
  pick: pick,
  pickWeight: pickWeight,
  sum: sum,
  shuffle: shuffle,
  format: format
}
