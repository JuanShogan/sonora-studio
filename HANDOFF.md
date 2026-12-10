# Sonora Studio — 开发交接文档（供后续 DeepSeek / 开发者继续迭代）

## 1. 仓库与部署关系

- **源码目录**：`D:\projects\sonora-studio`（React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Vitest）
- **线上部署目录**：`D:\projects\tools-showcase\sonora-studio\`
- **线上访问地址**：
  - 主站入口：`https://tools-showcase-f4m.pages.dev/`（造物目录 **NO.03 · sonora-studio**）
  - 应用直达：`https://tools-showcase-f4m.pages.dev/sonora-studio/`
- **部署机制**：`D:\projects\tools-showcase` 为纯静态站点，推送到 GitHub `origin main`（`https://github.com/JuanShogan/tools-showcase.git`）后，Cloudflare Pages 在 1 分钟内自动发布。

## 2. 修改源码后如何重新发布到线上

在 `D:\projects\sonora-studio` 完成代码修改后，依次运行：

```powershell
# 1. 类型检查 + 单元测试 + 生产构建（base: './' 已配好）
Set-Location D:\projects\sonora-studio
pnpm run typecheck
pnpm run test
pnpm run build

# 2. 同步静态产物到 tools-showcase/sonora-studio/
Remove-Item -Recurse -Force D:\projects\tools-showcase\sonora-studio
Copy-Item -Recurse D:\projects\sonora-studio\dist D:\projects\tools-showcase\sonora-studio

# 3. 提交并推送 tools-showcase 触发 Cloudflare Pages 自动部署
Set-Location D:\projects\tools-showcase
git add sonora-studio
git commit -m "chore: update sonora-studio build"
git push origin main
```

## 3. 核心模块架构

| 目录 / 文件 | 职责 |
| :--- | :--- |
| `src/types/music.ts` | 核心乐谱模型（`ScoreProject`, `Track`, `NoteEvent`, `InstrumentId`, `TranscriptionOptions`） |
| `src/data/instruments.ts` | 88 种模拟乐器元数据（流行与爵士 22 / 古典管弦 26 / 国风与世界 23 / 电子与人声 17）、GM 音色映射与 4 套打击乐鼓垫（爵士/堂鼓/TR-808/拉丁手鼓） |
| `src/data/presets.ts` | 5 首内置多轨示范曲（《青花韵》《D 大调卡农》《晴空漫步》《星夜编钟》《小星星》） |
| `src/audio/karplusStrong.ts` | Karplus-Strong 物理拨弦算法（木/十二弦/古典/电/爵士/失真/金属吉他、尤克里里、班卓、曼陀林、大键琴、Clavinet、古筝、古琴、琵琶、中阮、扬琴、西塔琴、竖琴、拨奏弦乐） |
| `src/audio/percussionSynth.ts` | 4 套完整打击乐合成引擎（原声爵士鼓、中国堂鼓民乐打击、TR-808 电子鼓机、拉丁手鼓打击） |
| `src/audio/instrumentSynth.ts` | 108 种乐器 Web Audio 物理/共振峰/人声/加性/模态合成器（同时兼容实时 `AudioContext` 与离线 `OfflineAudioContext`） |
| `src/audio/toneMatch.ts` | **音色匹配母带**：音源音色画像（34 段 LTAS + 响度曲线 + 立体声统计）、多段 EQ 匹配、响度跟随自动化、M/S 展宽 + Haas 去相关、软限幅与安全软削、离线蒙太奇量测 |
| `src/audio/audioEngine.ts` | 单例音频引擎：音乐厅卷积混响、25ms lookahead 调度器、原声轨零点对齐、**母带链接入（实时 AGC + 导出归一化）**、模态内 A/B 试听与立体声 WAV 离线渲染 |
| `src/transcription/fft.ts` | Radix-2 FFT、Lanczos-3 抗混叠重采样、RMS 动态归一化与波形峰值提取 |
| `src/transcription/timbreClassifier.ts` | 8 维声学音色特征自动匹配器（频谱质心/滚降/平坦度/起音延音/奇偶谐波/神经颤音/鼓组低频衰减），自动匹配最还原原音频的乐器并推荐 Top-3 候选 |
| `src/transcription/postProcess.ts` | 共享音频后处理：多频段起音与抛物线插值亚帧 BPM 测速、HPSS 鼓组提取、谐波鬼音抑制、Krumhansl 调性检测与声部流畅分轨 |
| `src/transcription/neuralTranscriber.ts` | Spotify Basic Pitch 本地神经网络扒谱引擎（916 KB 模型置于 `public/models/basic-pitch/`，显式张量释放 + 缓存瞬时重解码） |
| `src/transcription/audioTranscriber.ts` | 多分辨率 DSP 增强扒谱引擎：8192/2048 双分辨率 STFT、频谱白化、自动音准校准、精确谐波梳、局部动态阈值与维特比旋律追踪 |
| `src/transcription/runTranscription.ts` | 神经扒谱 + 多分辨率 DSP 双引擎调度（支持缓存重解码与无缝回退） |
| `src/transcription/transcribeWorker.ts` | Web Worker 后台分析封装，防止长音频 DSP 分析阻塞主线程 |
| `src/utils/midiCodec.ts` | 标准 SMF Format 0/1 MIDI 解析与导出 |
| `src/utils/musicTheory.ts` | 频率/MIDI 换算、简谱（相对调号升降号与高低音点）、五线谱自然音级与调号映射 |
| `src/components/PianoRollView.tsx` | 钢琴卷帘窗（拖拽音高/时值、量化吸附、他轨参考、实时高亮） |
| `src/components/JianpuView.tsx` | 简谱视图（纸质/暗色模式、打印、实时高亮） |
| `src/components/StaffView.tsx` | 纯 SVG 五线谱视图（高/低音/钢琴大谱表、加线、实时游标） |
| `src/components/VirtualInstrumentDeck.tsx` | 虚拟乐器演奏台（3 八度琴键 + 电脑键盘、古筝/吉他刮奏拨弦、8 键鼓垫、实时录谱） |
| `src/components/AudioTranscriberModal.tsx` | 音频上传/麦克风实录/演示音频扒谱与频谱对比工作台 |
| `src/tests/musicEngine.test.ts` | Vitest 自动化测试（乐理、MIDI 往返、单音/多声部/同音重复真实音频往返识别） |

## 4. 后续推荐迭代方向（可交由 DeepSeek 继续扩展）

1. **音色匹配母带再进化**
   - 现在 EQ 用的是"108 件合成器平均频谱"作为参考基线，对所有曲子一致且稳定；如果想让误差再降 2~3 dB，可以把 `measureProjectMontage` 的蒙太奇采样改成"按原曲响度加权 + 覆盖全曲"的抽样，并做两轮迭代（接口已预留 `{ measure: true }`）。注意：蒙太奇只取十几秒时，不同段落之间本身就能差 10 dB 以上，直接反推 EQ 会在两次导入间来回跳，务必先解决"代表性"问题。
   - 目前只做了静态 EQ；可继续加"分段 EQ"（前奏/主歌/副歌各一套），进一步贴合原曲。
2. **AI 扒谱精度升级**：可接入浏览器端 ONNX/TFJS 模型作为可选高精度模式，与现有零依赖 DSP 引擎互补。
3. **吉他六线谱（TAB）视图**：为吉他/贝斯/琵琶轨新增可互动指板与六线谱视图。
4. **和弦进行自动标注**：在简谱与钢琴卷帘窗上方自动识别并标注每小节和弦名称（如 `Cmaj7` / `Am7` / `F` / `G`）。
5. **鼓组识别增强**：当前 HPSS 在暗色、无强瞬态的素材上只认出很少的鼓点（实测 229 秒素材仅 50 击），可加入 onset 聚类与鼓件分类。
6. **移动端适配**：优化平板/手机竖屏下的混音台抽屉与触控琴键体验。

## 5. 2026-12 这轮改了什么（含实测数据）

针对"导入某段 MP3 后回放听起来不对"的反馈，做了一次离线量测驱动的调优。量测方法：把工程用 `OfflineAudioContext` 完整离线渲染，再和原音频做 1/3 倍频程长期平均频谱、响度包络、色度分布、峰值/削波对比。

| 指标 | 改动前 | 改动后 |
| :--- | ---: | ---: |
| 频谱平均绝对误差（40 Hz–12.5 kHz） | **14.5 dB** | **5.5 dB** |
| 2.5 kHz 以上高频误差 | +10 ~ +42 dB（严重过亮） | +1 ~ +13 dB |
| 响度包络对数相关 | **-0.11**（完全无关） | **0.68** |
| 整体 RMS 与原曲之差 | +5.6 dB | −2.2 dB（已对齐到同一响度） |
| 峰值 | 1.49（**削波 0.14%**） | 0.18（0 削波） |
| 立体声 side/mid | 0.06（几乎单声道） | 0.13（原曲 0.90） |
| 音级分布（chroma）余弦相似度 | 0.966 | 0.969 |

结论与后续建议：
- "听起来不对"的主因并不是音符错（chroma 一直很高），而是**合成器混音的高频过量 + 响度与动态完全跟不上原曲 + 削波**。这三点本轮都已解决。
- 立体声宽度只补到 0.13，是因为原曲是极端去相关的素材（side/mid 0.90，L/R 相关仅 0.13）。再往上展宽会明显发虚，属于刻意保留的取舍。
