export interface PatchExample {
  name: string
  tags: string[]
  summary: string
}

export interface AnalyzeDiffItem {
  key: string
  label: string
  from: string
  to: string
}

export const PATCH_EXAMPLES: PatchExample[] = [
  {
    name: 'Venus Pluck ET',
    tags: ['pluck', 'pad', 'evolving', 'aftertouch', 'ribbon', 'wavescan', 'mutant', 'factory'],
    summary: [
      'Patch: "Venus Pluck ET"',
      'MUT 1: WavStack (Src Sine, Ratio 1.000, Depth 30.9, Wet 100%)',
      'MUT 2: Harmonic (Src Sine, Ratio 1.016, Depth 30.5, Wet 100%)',
      'MUT 3: Osc Sync (Src Osc 1, Ratio 0.494, Depth 96.5, Wet 6%)',
      'MUT 4: WavStack (Src Sine, Ratio 1.000, Depth 59.5, Wet 100%)',
      'Filter Routing: Series',
      'Filter 1: LP Ladder 24, Cutoff 63.0, Res 30.2, Drive 44.8',
      'ENV 1: A 0ms / D 144ms / S 0.0 / R 144ms',
      'ENV 2 (Amp): A 0ms / D 2.56s / S 81.4 / R 2.04s',
      'ENV 3: A 0ms / D 768ms / S 68.1 / R 768ms',
      'ENV 4: A 896ms / D 3.84s / S 128.0 / R 2.30s',
      'LFO 2: Sine, Rate 0.37, Trig Off',
      'LFO 4: Sine, Rate 4.80, Trig Off',
      'Mod Matrix:',
      '  #1 LFO 2 Unipolar -> Osc 1 WaveScan (98.2)',
      '  #2 Env 3 -> Osc 1 Vol (84.0)  #3 Env 3 -> Osc 3 Vol (128.0)',
      '  #5 Env 4 -> Osc 2 Vol (91.8)  #10 Ribbon Absolute -> Matrix 9 Depth (20.8)',
      '  #15 Poly Aftertouch -> Matrix 14 Depth (4.0)',
      'Mod Chains (Nested):',
      '  Poly Aftertouch scales [#14 LFO 4 -> All Osc Pitch] (vibrato)',
      '  Ribbon Absolute scales [#9 LFO 3 -> Filt 1 Cutoff]',
      'Pre-FX: EQ, Post-FX: Chorus',
    ].join('\n'),
  },
  {
    name: 'Punchy Kick',
    tags: ['kick', 'drum', 'percussion', 'punch', 'bass', 'sine', 'pitch'],
    summary: [
      'Patch: "Punchy Kick"',
      'OSC 1: Sine, Semi -12, Vol 128.0',
      'Filter 1: LP Ladder 12, Cutoff 48.0, Res 25.0, Drive 20.0',
      'ENV 2 (Amp): A 0ms / D 224ms / S 0.0 / R 80ms',
      'ENV 3 (Pitch/Snap): A 0ms / D 44ms / S 0.0 / R 0ms',
      'Mod Matrix:',
      '  #1 Env 3 -> Osc 1 Pitch (+55.0)',
      '  #2 Env 3 -> Filt 1 Cutoff (+32.0)',
    ].join('\n'),
  },
  {
    name: 'FM Kick',
    tags: ['kick', 'fm', 'drum', 'percussion', 'mutant', 'metallic', 'techno'],
    summary: [
      'Patch: "FM Kick"',
      'OSC 1: Sine, Semi -12, Vol 128.0',
      'MUT 1: FM-Linear (Src Sine, Depth 15.0, Wet 100%)',
      'Filter 1: LP Ladder 12, Cutoff 80.0, Res 25.0, Drive 20.0',
      'ENV 2 (Amp): A 0ms / D 224ms / S 0.0 / R 80ms',
      'ENV 3 (Pitch/Snap): A 0ms / D 44ms / S 0.0 / R 0ms',
      'Mod Matrix:',
      '  #1 Env 3 -> Osc 1 Pitch (+55.0)',
      '  #2 Env 3 -> Filt 1 Cutoff (+32.0)',
      '  #3 Env 3 -> Mut 1 Depth (+88.0)',
    ].join('\n'),
  },
  {
    name: 'Kick Snare Loop',
    tags: ['loop', 'drum', 'kick', 'snare', 'step', 'lfo', 'arp', 'arpeggiator', 'rhythm', 'percussion'],
    summary: [
      'Patch: "Kick Snare Loop"',
      'OSC 1: Sine, Semi -12, Vol 128.0',
      'Noise: White, Vol 0.0 [via Mod]',
      'Filter 1: Cutoff 40.0, Res 20.0, Drive 32.5',
      'LFO 1: Step, Rate 1/8 (Sync), Trig Single, OneShot Step, Steps 8 [512,512,1024,512,512,512,1024,512]',
      'Mod Matrix:',
      '  #1 Env 3 -> Osc 1 Pitch (+64.0)',
      '  #3 LFO 1 -> Noise Vol (+128.0)',
      '  #4 LFO 1 -> Filt 1 Cutoff (+128.0)',
      '  #5 LFO 1 -> Osc 1 Vol (-128.0)',
      'Arp: On, 120.0 BPM, 1/8, Gate 45, Swing 54',
      'Key insight: Trig=Single + OneShot=Step keeps LFO 1 advancing 1 step per Arp note without resetting.',
    ].join('\n'),
  },
]

const ZH_TAG_SYNONYMS: Array<[RegExp, string[]]> = [
  [/温暖|模拟|复古|磁带/, ['warm', 'analog', 'vintage', 'lofi', 'lo-fi', 'pad']],
  [/铺底|氛围|长音|云雾/, ['pad', 'ambient', 'drone', 'evo', 'texture']],
  [/底鼓|kick/, ['kick', 'drum', 'perc']],
  [/军鼓|snare/, ['snare', 'drum', 'perc']],
  [/打击|鼓/, ['perc', 'drum', 'hit', 'kick', 'snare']],
  [/贝斯|低音|acid/, ['bass', 'sub', 'acid']],
  [/钟声|金属|铃/, ['bell', 'fm', 'metallic', 'chime']],
  [/拨弦|pluck/, ['pluck', 'arp']],
  [/主音|lead/, ['lead', 'mono', 'solo']],
  [/弦乐|strings/, ['string', 'strings', 'pad']],
  [/铜管|brass/, ['brass', 'horn']],
  [/琶音|arp|循环/, ['arp', 'seq', 'rhythm', 'step']],
  [/键盘|电钢|piano|ep/, ['keys', 'ep', 'piano', 'poly']],
]

export function selectRelevantExamples(query: string, limit = 2): PatchExample[] {
  const q = query.toLowerCase()
  const expanded = new Set<string>()
  for (const [re, tags] of ZH_TAG_SYNONYMS) {
    if (re.test(q)) {
      for (const t of tags) expanded.add(t)
    }
  }
  const scored = PATCH_EXAMPLES.map((ex) => {
    let score = 0
    if (q.includes(ex.name.toLowerCase())) score += 5
    for (const tag of ex.tags) {
      const tl = tag.toLowerCase()
      if (q.includes(tl)) score += 2
      else if (expanded.has(tl)) score += 1.5
    }
    return { ex, score }
  })
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.ex)
}

export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) {
    throw new Error('模型返回了空内容，未能解析 JSON')
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = fenced ? fenced[1].trim() : trimmed
  try {
    return JSON.parse(raw)
  } catch {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1))
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err)
        throw new Error(`模型返回的 JSON 解析失败：${detail}`)
      }
    }
    throw new Error('模型未返回合法 JSON 对象')
  }
}

export function buildAskInstruction(opts: {
  prompt: string
  patchSummary?: string | null
  audioSummary?: string | null
}): string {
  const userPrompt = opts.prompt.trim()
  const patchSummary = opts.patchSummary?.trim() || ''
  const audioSummary = opts.audioSummary?.trim() || ''
  const examples = selectRelevantExamples(`${userPrompt}\n${patchSummary}`, 2)
  const exampleBlock = examples.length
    ? [
        '',
        '参考真实 Hydrasynth 预设摘要（少样本参考，只借鉴 sweet-spot 参数与调制思路）：',
        ...examples.map((e) => `--- ${e.name} ---\n${e.summary}`),
      ]
    : []

  return [
    '你是 ASM Hydrasynth 音色设计导师。不要调用任何工具，也不要执行任何命令。只输出一个合法 JSON 对象（不要 markdown 代码块或多余文字）：',
    '{"title":"简短音色名","subtitle":"如 4 步方案","plan":"2-3句中文说明整体思路","steps":[{"title":"步骤名","detail":"1-2句中文解释原因和听感","chips":["Wave: Sine","Env 3-->Filt 1 Cutoff,depth=32.0"],"status":"pending","checkpoint":true,"actions":[{"op":"init"},{"op":"patch","name":"Name","label":"Step 1","params":{"osc1type":0,"osc1semi":-12,"env2decaysyncoff":"224ms"}},{"op":"mod_animate","sourceKind":"matrix","sourceId":3,"targetKey":"filter1cutoff","depth":"+32.0","durationMs":2000,"label":"Env 3 -> Filter 1 Cutoff"}]}]}',
    '可用参数 key（重要：数字必须是原始整数，不要把界面 0..128 的显示值当成 0..1024 原始值！例如 Cutoff 显示 45.5 对应的原始值是 364；也支持语义字符串如 "224ms"、"+55.0"、"1/8"、"FM-Linear"）：',
    '- osc1type (0..218数字, 0=Sine, 1=Triangle, 2=TriSaw, 3=Saw, 4=Square), osc1semi (-36..36), mixerosc1vol (0..1024), mixernoisevol (0..1024)',
    '- env2attacksyncoff, env2decaysyncoff, env2sustain, env2releasesyncoff (Env 2=Amp, 0..1024 或语义时间)',
    '- env3attacksyncoff, env3decaysyncoff, env3sustain, env3releasesyncoff (Env 3=Mod, 0..1024 或语义时间)',
    '- filter1cutoff (0..1024, 512≈64.0), filter1resonance (0..1024), filter1drive (0..1024)',
    '- mutant1mode (如"FM-Linear"), mutant1sourcefmlin (如"Sine"), mutant1depth, mutant1wet, mutant1ratio',
    '- modmatrixNmodsource (如"Env 3","LFO 1"), modmatrixNmodtarget (如"Osc 1 Pitch","Filt 1 Cutoff","Mut 1 Depth","Noise Vol","Osc 1 Vol"), modmatrixNdepth (语义如"+55.0"或0..1024且512=0)',
    '- lfo1wave (10=Step), lfo1bpmsync (0/1), lfo1ratesyncon (如"1/8","1/16"), lfo1trigsync ("Single"), lfo1oneshot ("Step"), lfo1steps (2..64), lfo1smooth (0..127), lfo1step1..16 (0..1024, 512=0)',
    '- arpenable (0/1), arptempo (1200=120BPM), arpdivision ("1/8"/"1/16"), arpgate (5..100), arpswing (50..75)',
    'mod_animate 的 sourceKind 为 "matrix" 或 "macro"；matrix 时 sourceId: 1-5=Env1-5, 6-10=LFO1-5；macro 时 sourceId: 1-8 = Macro 1-8，可附带 slot: 1-8；targetKey 必须是 Overview 可见参数（如 filter1cutoff, mutant1depth, mutant1wet, mixerosc1vol, mixernoisevol）。所有调制（包括 Macro 分配）优先用 mod_animate 演示连线与 depth 动画；不要只把 macroNtarget/macroNdepth 放进 patch。',
    ...exampleBlock,
    ...(audioSummary
      ? [
          '',
          '当前音色的实时音频测量（由声卡输入录制并分析的真实听感；请用它理解包络、亮度、谐波、调制与质感，并据此更有针对性地设计或调整方案；不要把测量数字当成参数值照抄）：',
          audioSummary,
        ]
      : []),
    ...(patchSummary
      ? [
          '',
          '当前编辑器已加载的音色摘要（如果用户要求分析、拆解或基于当前音色修改，请紧扣这份摘要）：',
          patchSummary,
        ]
      : []),
    '规则：1) 为了不打断用户持续按住琴键发音，尽量不要使用 op:"init"（整包 SysEx 会断音），直接用 op:"patch" 实时修改 NRPN 参数！2) 若调整 mutantNmode/depth/ratio/feedback，同一步必须把 mutantNwet 推到可听值（如 665=65%）或显式拆成“先开 Wet 试听 → 再归零交给 Macro”。3) 若提供了当前音色音频分析，请结合真实声学特征（如过亮/过暗、攻击快慢、噪声/失谐/运动感）做诊断和取舍，使参数调整服务于实际听感。4) 若方案有 2 步及以上，请选择 1-2 个最适合试听复核的关键节点，在对应 step 上加 "checkpoint": true（例如核心振荡器/滤波/包络完成后、或最终音色塑形后；最多 3 个，不要每一步都加）；单步方案可不设。5) 调制步骤标签：每个调制槽位只写 1 个 chip，格式严格为 "可读source-->可读destination,depth=格式化值"（例如 "Env 3-->Filt 1 Cutoff,depth=32.0"、"Poly Aftertouch-->Filt 1 Cutoff,depth=24.2"、"Macro 1-->Filt 1 Cutoff,depth=47.0"）；不要把同一调制槽的 source/destination/depth 拆成多个 chips，也不要把同一调制槽拆到多个步骤。同一调制槽的 actions 必须放在同一个 step 里；非调制参数仍用 "Label: Value"。',
    `用户需求：${userPrompt}`,
  ].join('\n')
}

export function buildAnalyzeInstruction(opts: {
  patchName: string
  modeLabel: string
  diffItems: AnalyzeDiffItem[]
  audioSummary?: string | null
}): string {
  const examples = selectRelevantExamples(opts.patchName, 1)
  const exampleHint = examples.length
    ? [`参考同类预设结构：${examples[0].name}\n${examples[0].summary}`]
    : []
  const audioSummary = opts.audioSummary?.trim() || ''
  const diffLines = opts.diffItems.map((d) => `${d.key} (${d.label}): ${d.from} -> ${d.to}`).join('\n')

  return [
    '你是 ASM Hydrasynth 音色拆解导师。不要调用任何工具，也不要执行任何命令。只输出一个合法 JSON 对象（不要 markdown 代码块或多余文字）：',
    '{"title":"音色拆解标题","subtitle":"如 9 步还原","plan":"2-3句中文说明整体架构与听感演进","steps":[{"title":"简短步骤名","detail":"1-2句中文解释这一步从起点改到目标带来了什么听感变化与原因","keys":["osc1type","mixerosc1vol"]}]}',
    '重要规则：',
    '1. 你不需要输出任何参数数值，只需把下面的差异 key 按声音设计顺序分组放进每步的 keys 数组里（前端会直接读取原始真实值执行）。',
    '2. 步骤数量不要限制在 4 步：按音色复杂度自由拆解（简单 4-6 步，复杂 8-16 步都可以），每一步只聚焦一个清晰的听觉模块或调制路线，越容易听懂越好。',
    '3. 建议顺序：振荡器与混合 → Mutant/Ring/Noise → 滤波器 → 振幅/包络 → LFO 与调制矩阵 → Macro 分配 → 效果器(Pre/Post FX/Delay/Reverb) → Arp/Voices。',
    '4. 不要编造不在列表里的 key，也不要提出“再推高一点/加点Drive”这种偏离原音色的改动——你的任务是忠实拆解并还原当前音色。',
    '5. 零碎的细微参数可以不用强行塞进前面的步骤，系统会自动把未归类的 key 放到最后一个“细节与收尾补齐”步骤。',
    '6. 若附带“当前音色实际音频测量”，请在每一步的 detail 中融入真实听感与声学特征（例如起音快慢、亮度变化、谐波丰富度、噪声/失真/合唱/晃动等）来解释这一步对声音的塑造；但参数值必须使用差异列表中的真实数值，不要编造。',
    '7. 同一调制槽（modmatrixNmodsource / modmatrixNmodtarget / modmatrixNdepth，或 macroMtargetS / macroMdepthS）的 keys 必须全部放在同一个步骤里，不要拆分到多个步骤；前端会把它们合并成一个 "source-->destination,depth=value" 标签。',
    ...exampleHint,
    ...(audioSummary ? ['当前音色实际音频测量（请用它校准对真实声音的理解）：', audioSummary] : []),
    `当前音色名：${opts.patchName}`,
    `起点模式：${opts.modeLabel}`,
    `以下是从起点到当前音色的全部真实参数差异（共 ${opts.diffItems.length} 项）：`,
    diffLines,
  ].join('\n')
}

export function buildMacroInstruction(opts: {
  patchSummary: string
  macroState?: string | null
  audioSummary?: string | null
  freeMacros?: number[]
}): string {
  const allowedMacros = Array.isArray(opts.freeMacros)
    ? opts.freeMacros.filter((n) => Number.isInteger(n) && n >= 1 && n <= 8)
    : []
  const macroList =
    allowedMacros.length > 0
      ? allowedMacros.map((n) => `Macro ${n}`).join('、')
      : 'Macro 状态中所有 defined=no 的 Macro'
  const audioSummary = opts.audioSummary?.trim() || ''
  const macroState = opts.macroState?.trim() || ''

  return [
    '你是 ASM Hydrasynth 音色设计与演奏性导师。不要调用任何工具，也不要执行任何命令。只输出一个合法 JSON 对象（不要 markdown 代码块或多余文字）：',
    '{"title":"Macro 扩展方案","subtitle":"如 3 个宏控制","plan":"2-3句中文说明这些 Macro 如何拓展当前音色的表现力","steps":[{"title":"Macro 1 · Brightness","detail":"1-2句中文解释拧动这个 Macro 会发生什么、适合什么演奏场景","chips":["Macro 1-->Filt 1 Cutoff,depth=47.0"],"status":"pending","actions":[{"op":"patch","label":"命名 Macro 1","params":{},"macroNames":{"1":"Brightness"}},{"op":"mod_animate","sourceKind":"macro","sourceId":1,"slot":1,"targetKey":"filter1cutoff","depth":700,"durationMs":1800,"label":"Macro 1 -> Filter 1 Cutoff"}]}]}',
    '重要规则：',
    '1. 你的任务是基于当前音色，只补充 Macro 调制方案来增加音色可调性和演奏拓展性；不要重写基础音色参数，不要使用 op:"init"，不要修改 Patch 名称。',
    `2. 必须且只能为以下所有未定义 Macro 各生成恰好一个步骤：${macroList}。不能遗漏列表中的任何一个 Macro，也不要操作其它已定义 Macro 或覆盖已有分配；步骤数必须等于需要补全的 Macro 数量。`,
    '3. 给每个 Macro 一个清晰的演奏意图（例如 Brightness、Motion、Bite、Space、Attack、Growl、Detune），每个 Macro 配 1-2 个相关目标形成自然的联动；不要为了凑数量使用无关参数。每个步骤的 title 用 "Macro N · 名称"，actions 包含命名该 Macro 的 patch(macroNames) 和对应的 mod_animate。',
    '4. 每个 mod_animate 必须带 sourceKind:"macro"、sourceId（Macro 1-8）、slot（1-8）、targetKey、depth、durationMs 和 label。depth 用 0..1024 原始整数：512=0，>512 正向，<512 负向；建议控制在 600-780 或 240-400 之间，避免过于极端。',
    '5. targetKey 必须是 Overview 可见且可被调制目标列表支持的参数，常用：filter1cutoff、filter1resonance、filter1drive、filter2cutoff、filter2resonance、mutant1depth、mutant1ratio、mutant1wet、mutant2depth、mutant2wet、mixerosc1vol、mixerosc2vol、mixernoisevol、delaywet、delayfeedback、reverbwet、lfo1ratesyncoff、lfo1level、osc1wavscan。不要使用 macroNpanelvalue 自身或不存在的参数。',
    '6. 每一步尽量对应一个 Macro：用 1 个 patch 动作写 macroNames 命名（params 留空即可），再用若干 mod_animate 动作演示接线。每个调制目标只写 1 个合并 chip，严格使用 "Macro N-->目标,depth=格式化值" 形式（例如 "Macro 1-->Filt 1 Cutoff,depth=47.0"），不要拆出独立的 Source/Destination/Depth 标签。不要直接把 macroNtarget/macroNdepth 写进 patch 的 params，也尽量不要改 macroNpanelvalue，保持当前基础音色不被改写；在 detail 中说明用户拧动 Macro 后的变化即可。',
    '7. 若附带了当前音色的实际音频测量，请根据真实听感选择最有价值、最有拓展性的 Macro 方向（例如声音偏暗就优先 Brightness，声音太干就做 Space，动态平就做 Motion/Attack），让功能与当前声音互补。',
    ...(audioSummary ? ['', '当前音色的实时音频测量：', audioSummary] : []),
    ...(macroState ? ['', '当前 Macro 槽位状态（name/panelvalue/已用槽位）：', macroState] : []),
    '',
    '当前编辑器音色摘要：',
    opts.patchSummary.trim(),
  ].join('\n')
}

export function buildReviewInstruction(opts: {
  goal: string
  patchSummary: string
  audioSummary: string
  completedSteps: string
  upcomingSteps: string
}): string {
  return [
    '你是 ASM Hydrasynth 音色设计导师，正在进行“生成途中试听复核”。请根据原始目标、当前 Patch 摘要、刚采集的真实音频分析，以及已完成/待执行步骤，判断当前声音是否在正确方向上。',
    '不要调用任何工具，也不要执行任何命令。只输出一个合法 JSON 对象（不要 markdown 代码块或多余文字）：',
    '{"verdict":"on_track 或 adjust","assessment":"1-2句中文听感评估：实际声音与目标的差距","actions":[{"op":"patch","label":"复核修正：...","params":{"filter1cutoff":420}}],"revisedSteps":[{"title":"后续步骤标题","detail":"1-2句中文说明","chips":["参数: 值"],"status":"pending","actions":[{"op":"patch","params":{"filter1resonance":180}}]}]}',
    '判断与决策规则：',
    '1. 比较“用户目标”与“当前音频真实测量”：如果当前音色已在正确方向、无需改动，返回 {"verdict":"on_track","assessment":"...","actions":[],"revisedSteps":[]}。',
    '2. 如果需要调整：用 actions 对当前声音做最小必要的修正（通常 1-4 个动作）；这些修正会立刻在当前音色上执行，可用来纠正之前步骤过头/不足的地方。不要使用 op:"init"，不要整体重写已做好的部分。',
    '3. 如果后续原计划需要改道，用 revisedSteps 返回调整后的“剩余步骤”（精简、可执行，保持原风格），前端会用它们替换尚未执行的步骤；如果后续计划仍然合适，revisedSteps 传 [] 即可。',
    '4. actions 与 revisedSteps[].actions 只能使用有效的 Hydrasynth action：patch（params 为参数 key → 原始整数或语义字符串，如 "224ms"、"+55.0"；不要写 macroNtarget/macroNdepth 内联，Macro 用 mod_animate）、mod_animate（字段直接放在 action 顶层，不要包在 params 里：{"op":"mod_animate","sourceKind":"matrix 或 macro","sourceId":数值,"route":数值可选,"slot":数值可选,"targetKey":"Overview 可见参数","depth":0..1024,"durationMs":1800}；matrix sourceId 1-34，macro sourceId 1-8）、note（可选）。不要返回 init，不要使用 sourceKind:"lfo"。',
    '5. 参数 key 示例：osc1type、osc1semi、mixerosc1vol、mixernoisevol、env2attacksyncoff、env2decaysyncoff、env2sustain、env2releasesyncoff、filter1cutoff、filter1resonance、filter1drive、mutant1mode、mutant1depth、mutant1wet、lfo1ratesyncoff、lfo1wave、prefxtype、delaywet、reverbwet、reverbpredelay。若不确定某个 key 是否存在，优先使用当前 Patch 摘要中已经出现的 key。',
    '6. 保持简洁克制：不要因为细小差异就大改；优先服务用户的核心听感目标。',
    '7. revisedSteps 如需写 chips，调制槽位同样使用单个合并标签 "可读source-->可读destination,depth=格式化值"，不要拆成多个 Source/Destination/Depth 标签。',
    '',
    `用户原始目标：${opts.goal.trim() || '改善当前音色'}`,
    '',
    '当前 Patch 摘要：',
    opts.patchSummary.trim(),
    '',
    '当前实际音频分析（刚采集）：',
    opts.audioSummary.trim(),
    '',
    '已完成的步骤（含当前步骤）：',
    opts.completedSteps.trim() || '（无）',
    '',
    '尚未执行的步骤（如需要调整，用 revisedSteps 返回新的剩余步骤）：',
    opts.upcomingSteps.trim() || '（无，当前已是最后一步）',
  ].join('\n')
}
