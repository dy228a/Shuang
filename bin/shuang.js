#!/usr/bin/env node

const fs = require('fs')
const path = require('path')
const readline = require('readline')
const vm = require('vm')

const root = path.resolve(__dirname, '..')
const context = vm.createContext({ console })
vm.runInContext('var Shuang = { resource: { dict: {}, dictHant: {}, bopomofo: {}, schemeList: {}, scheme: {}, keyboardLayoutList: {}, keyboardLayout: {}, emoji: { right: "✓", wrong: "✗" } }, core: { model: {}, current: {}, order: { shengIndex: 0, yunIndex: 0 }, history: [], keyboardLayout: {} }, app: { setting: { config: {} }, modeList: {}, action: {} } };', context)

function load(relativePath) {
  vm.runInContext(fs.readFileSync(path.join(root, relativePath), 'utf8'), context, { filename: relativePath })
}

load('src/dict.js')
load('src/dict-hant.js')
load('src/bopomofo.js')
load('src/scheme-list.js')
load('src/mode-list.js')
load('src/keyboard-layout-list.js')
load('src/core.js')
const S = context.Shuang

const aliases = Object.fromEntries(Object.entries(S.resource.schemeList).map(([id, name]) => [name.replace(/[*]/g, ''), id]))
const modeNames = Object.fromEntries(Object.entries(S.app.modeList).map(([id, mode]) => [mode.name, id]))

function help() {
  console.log(`双拼练习 CLI\n\n用法：shuang [选项]\n\n选项：\n  -s, --scheme <方案>  双拼方案，默认自然码\n  -m, --mode <模式>    all-random、all-order、hard-random、hard-random-without-pinyin\n  -n, --count <数量>   练习题数，默认不限\n      --no-pinyin      使用无拼音模式的简写\n  -h, --help           显示帮助\n\n练习中输入双拼编码并回车，输入 ? 查看答案，输入 q 退出。`)
}

function parseArgs(args) {
  const options = { scheme: 'ziranma', mode: 'all-random', count: Infinity }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '-h' || arg === '--help') return { help: true }
    if (arg === '--no-pinyin') { options.mode = 'hard-random-without-pinyin'; continue }
    const [key, inline] = arg.split('=', 2)
    const value = inline || args[++i]
    if (key === '-s' || key === '--scheme') options.scheme = value
    else if (key === '-m' || key === '--mode') options.mode = value
    else if (key === '-n' || key === '--count') options.count = Number(value)
    else throw new Error(`未知参数：${arg}`)
  }
  if (aliases[options.scheme]) options.scheme = aliases[options.scheme]
  if (!S.resource.schemeList[options.scheme]) throw new Error(`未知方案：${options.scheme}`)
  if (modeNames[options.mode]) options.mode = modeNames[options.mode]
  if (!S.app.modeList[options.mode]) throw new Error(`未知模式：${options.mode}`)
  if (!Number.isFinite(options.count) && options.count !== Infinity || options.count < 1) throw new Error('题数必须是正整数')
  return options
}

function chooseQuestion(mode) {
  if (mode === 'all-order') return S.core.model.getByOrder()
  if (mode === 'hard-random' || mode === 'hard-random-without-pinyin') return S.core.model.getHardRandom()
  return S.core.model.getRandom()
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) return help()
  load(`src/scheme/${options.scheme}.js`)
  S.app.setting.config = { scheme: options.scheme, mode: options.mode, bopomofo: 'false' }
  S.core.current = chooseQuestion(options.mode)
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  let completed = 0
  console.log(`双拼练习 · ${S.resource.schemeList[options.scheme]} · ${S.app.modeList[options.mode].name}`)
  console.log('输入双拼编码并回车，? 查看答案，q 退出。\n')
  const ask = () => {
    const current = S.core.current
    const prompt = options.mode === 'hard-random-without-pinyin' ? `${current.dict} › ` : `${current.view.sheng}${current.view.yun} ${current.dict} › `
    rl.question(prompt, answer => {
      const input = answer.trim()
      if (input.toLowerCase() === 'q') return rl.close()
      current.beforeJudge()
      if (input === '?') {
        console.log(`答案：${[...current.scheme].join(' / ')}`)
        return ask()
      }
      const ok = input.length === 2 && current.judge(input[0], input[1])
      if (ok) {
        completed++
        console.log('✓ 正确\n')
        if (completed >= options.count) { console.log(`完成 ${completed} 题。`); return rl.close() }
        S.core.current = chooseQuestion(options.mode)
      } else console.log(`✗ 错误，输入 ? 查看答案\n`)
      ask()
    })
  }
  rl.on('close', () => process.stdout.write('\n再见！\n'))
  ask()
}

try { main().catch(error => { console.error(`错误：${error.message}`); process.exitCode = 1 }) } catch (error) { console.error(`错误：${error.message}`); process.exitCode = 1 }
