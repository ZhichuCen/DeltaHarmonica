# 口琴谱台 · Delta Harmonica

在手机上播放《三角洲行动》的八轨口琴谱，在电脑上跟着音符手弹。网页负责提示节奏和键位，两台设备无需连接。

[打开手机曲谱库](https://zhichucen.github.io/DeltaHarmonica/)

## 手机上跟弹

1. 用手机浏览器打开站点，在曲库选一首歌。初练可以先调到 0.5×。
2. 在电脑游戏里拿出口琴。手机点播放，数完预备拍，音符抵达判定线时按对应键。八轨从左到右是 `Z X C V B N M ,`。
3. 长音按住对应键直到音符尾端。看见左、右、中键提示时，分别配合鼠标左键降八度、右键升八度或中键升半音。键位以游戏内设置为准。

有高潮标记的曲谱可以点 **从高潮开始**。播放器会按当前倍速数完一小节，从该编配的副歌弱起或第一音开始。副歌版会从谱首进入；完整版的起点按各自谱面计时。

可以将网页加到手机主屏幕。iPhone 在 Safari 的分享菜单选“添加到主屏幕”，Android 在 Chrome 菜单选“安装应用”或“添加到主屏幕”。从要使用的入口联网打开一次，等网页和内置曲库缓存完成后，即可断网打开。社区谱在首次选曲时从标注的上游读取，校验后保存在这台设备的浏览器缓存中。再次打开这首曲子可以离线播放。点播放器曲名下方的「谱源」可查看编配来源。

## 桌面浮窗

在桌面播放页点击“浮窗”，把谱面拖到游戏画面旁边。浮窗使用浏览器原生的 Document Picture-in-Picture，请保持原网页打开。建议用最新版桌面 Chrome 或 Edge，游戏选择无边框窗口。其他浏览器可以用普通网页，或在独立手机上看谱。能否盖在游戏画面上取决于系统、游戏窗口模式和浏览器，独占全屏需要在实际设备上验证。[Chrome 的 Document Picture-in-Picture 说明](https://developer.chrome.com/docs/web-platform/document-picture-in-picture)

## 本地开发

使用 Node.js 22.18 或更新的 22.x 版本及 npm。

```sh
npm ci
npm run dev
```

开发服务器启动时会生成曲库索引。曲谱文件变更后，重启开发服务器即可重新生成。要检查正式版本和离线播放，在电脑上运行下列命令，打开终端打印的 localhost 地址。

```sh
npm run build
npm run preview
```

构建产物在 `dist/`。离线缓存需要 HTTPS 或本机 localhost，手机通过局域网 HTTP 地址访问时只能预览普通网页。

## 添加曲谱

在仓库根目录的 `scores/` 下添加一个 JSON 文件。示例文件名为 `scores/scale.json`。

```json
{
  "id": "scale",
  "title": "音阶练习",
  "artist": "原创练习",
  "bpm": 80,
  "beatsPerBar": 4,
  "level": "入门",
  "notes": [
    { "beat": 0, "duration": 1, "pitch": 60 },
    { "beat": 1, "duration": 1, "pitch": 62 },
    { "beat": 2, "duration": 2, "pitch": 64 }
  ]
}
```

- `id` 与文件名一致，使用小写英文字母、数字和分隔用的连字符。`index` 为保留名。
- `bpm` 是每分钟拍数，`beatsPerBar` 是每小节拍数。`level` 取“入门”“进阶”或“挑战”。
- `beat` 从第 0 拍起算，`duration` 以拍为单位，可以用小数。按起拍顺序写单声部音符，两音之间留出的拍数就是休止。
- `pitch` 使用 MIDI 整数音高，中央 C（C4）为 60，可演奏范围为 48 至 85。`order` 可选，用于指定曲目排列顺序。
- 可选的 `highlights` 示例为 `[{"beat": 32, "label": "第一遍副歌"}]`。按钮使用第一个标记。
- 如果曲末需要留白，可填写 `totalBeats`。省略时，以最后一个音的结束拍为准。

运行 `npm run build` 会校验谱面并生成索引与播放文件。提交源谱 `scores/<id>.json` 即可。

## 发布到 GitHub Pages

1. 将项目推送到 GitHub 仓库的 `main` 分支。
2. 在仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 在 **Actions → Deploy to GitHub Pages → Run workflow** 运行一次，或再次推送到 `main`。工作流安装依赖、生成曲库并部署 `dist/`。
4. 打开部署结果里 **github-pages** 环境提供的网址。项目站点通常位于 `https://<用户名>.github.io/<仓库名>/`，可直接在手机浏览器打开。

部署保留相对资源路径，同一套静态文件也可托管在其他 HTTPS 服务的子目录下。[GitHub Pages 自定义工作流说明](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
