/**
 * AB 版首次启动提示。
 *
 * 只在第一次启动时弹一次。
 *
 * 为什么用 @system.file 而不是 @system.storage：
 * RW6Toolbox 项目里实测过 storage 在手表上不可靠（冷启动后第一次能写、
 * 之后写不进去）。这个标记如果丢了，弹窗会在每次启动时都出现，
 * 比不弹更烦人 —— 所以用文件落盘。
 */

const file = require('@system.file')

const DIR = 'internal://files/lrab'
const PATH = DIR + '/notice.flag'

const NOTICE_TEXT =
  '此版为 AstroBox 用户专属版，使用 release 签名，' +
  '包名与原在表盘自定义工具上发布的人生重开模拟器不同，数据不互通。' +
  '如您为原表盘自定义用户，请前往表盘自定义进行更新，感谢配合！'

function ensureDir(onDone) {
  file.mkdir({
    uri: DIR,
    recursive: true,
    success: function () { onDone() },
    fail: function () { onDone() }
  })
}

/** 读取标记是否存在。文件存在 = 已展示过 */
function hasShown(onDone) {
  ensureDir(function () {
    file.access({
      uri: PATH,
      success: function () { onDone(true) },
      fail: function () { onDone(false) }
    })
  })
}

/** 写入标记（内容无所谓，用 access 判断存在性） */
function markShown(onDone) {
  ensureDir(function () {
    file.writeText({
      uri: PATH,
      text: '1',
      success: function () { if (onDone) onDone(true) },
      fail: function () { if (onDone) onDone(false) }
    })
  })
}

module.exports = {
  NOTICE_TEXT: NOTICE_TEXT,
  hasShown: hasShown,
  markShown: markShown,
}
