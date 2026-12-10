# Sonora Studio 声律工坊

> **SHOGAN LAB // NO.03** — 零后端、纯浏览器运行的模拟乐器演奏与智能音频识别扒谱工作站。

- **在线体验**：<https://tools-showcase-f4m.pages.dev/sonora-studio/>
- **SHOGAN LAB 主站**：<https://tools-showcase-f4m.pages.dev/>

---

## 核心特性

1. **19 种全分类离线模拟乐器引擎**（Web Audio API 物理建模 + 共振峰 + 模态合成 + 音乐厅卷积混响，零外部 CDN 依赖）
   - **现代流行（7）**：电钢琴 Rhodes、原声木吉他、电吉他、电贝斯、模拟合成主音、氛围合成铺底、爵士鼓组
   - **古典管弦（6）**：音乐会三角钢琴、小提琴、大提琴、交响长笛、单簧管、竖琴
   - **国风民乐（6）**：古筝、江南竹笛（含笛膜高频共振）、琵琶、二胡（含滑音揉弦）、曾侯乙编钟、中国堂鼓打击乐（大鼓/木鱼/碰铃/大锣）
2. **浏览器端 DSP 音频识别扒谱 & MIDI / WAV 双向流转**
   - 拖入 `MP3 / WAV / OGG / M4A / FLAC` 音频，Web Worker 执行中心对齐多分辨率 STFT、HPSS 谐波打击分离、BPM 节拍追踪、迭代谐波梳多音高识别、同音再起音切分、Krumhansl 调性估计与智能多轨分声部。
   - 支持**麦克风实录哼唱/乐器扒谱**与**一键生成演示音频体验扒谱**。
   - 支持标准 `.mid`（SMF 0/1）导入/导出、高音质立体声 `.wav` 离线渲染导出与 `.sonora.json` 工程存取。
3. **四大同步交互视图（Synetica 轻奢极简浅色 Bento 界面）**
   - **钢琴卷帘窗（Piano Roll）**：拖拽编辑音高/时值、吸附量化、升降八度、他轨参考与播放高亮。
   - **简谱视图（1 2 3 4 5 6 7）**：自动随调号换算、高低音点、升降记号、下划线时值与打印。
   - **五线谱视图（Standard Staff）**：纯 SVG 排谱、自动高/低音/钢琴大谱表、加线与实时播放游标。
   - **虚拟乐器演奏台**：3 八度琴键（键盘 `Z–M`、`Q–I` 演奏）、古筝/竖琴互动刮奏拨弦板、8 键打击乐鼓垫，支持**实时弹奏录谱**。

## 本地开发

```bash
pnpm install
pnpm dev
```

打开浏览器访问 `http://127.0.0.1:5178` 即可运行。

## 测试与构建

```bash
pnpm run typecheck   # TypeScript 类型检查
pnpm run test        # Vitest 自动化测试（含真实音频往返扒谱验证）
pnpm run build       # 构建静态产物至 dist/（base: './'）
```

详细架构与部署交接文档见 [HANDOFF.md](./HANDOFF.md)。

## License

[MIT](./LICENSE) © 2026 JuanShogan
