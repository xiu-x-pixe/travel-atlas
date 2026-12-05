# 足迹地图（Travel Atlas）

这是一个适合 GitHub Pages 的静态足迹地图原型，支持：

- 本地 Leaflet 和中国范围卫星瓦片（缩放级别 3–8，继续放大时使用瓦片放大）
- 本地中国行政区边界和城市标注，可在卫星地图与 2D 平面图之间切换
- 2D 地图显示河流及概略森林生态区；城市名称可悬停高亮轮廓、点击创建足迹
- 双击地图创建足迹；缩放到局部时尝试在线高清卫星影像，断网时保留离线底图
- 高清缩放时隐藏行政边界、显示县名；比例尺约 2 公里或更近时显示镇名，并提供地图全屏预览
- 江河、湖海、山峰与岛屿等自然地名使用独立字体和颜色；大型自然地名在比例尺约 20 公里时开始出现
- 地图点击选点
- 中国城市/地点搜索
- 地点名称、日期、多张照片
- 浏览器本地保存
- 导入 / 导出 `data.json`
- 电脑与手机响应式布局

## 本地预览

可以直接双击项目中的 `index.html` 打开离线地图。地点搜索依赖在线服务；要读取仓库里的 `data.json`，建议在项目目录启动本地服务器：

```bash
python -m http.server 8000
```

然后打开 <http://localhost:8000>。

## 发布到 GitHub Pages

1. 在 GitHub 新建一个仓库，例如 `travel-atlas`。
2. 将本目录中的 `index.html`、`styles.css`、`app.js` 和 `README.md` 推送到仓库。
3. 进入仓库的 **Settings → Pages**。
4. 在 **Build and deployment** 中选择 **GitHub Actions**，工作流会在推送到 `main` 后自动部署。
5. 等待 GitHub Actions 完成后打开生成的 Pages 地址。

部署成功后，可访问 <https://xiu-x-pixe.github.io/travel-atlas/>。

## 数据与公开范围

当前版本优先把足迹和照片数据保存到浏览器 `localStorage`，并支持导出 `data.json`。页面启动时会尝试读取仓库根目录的 `data.json`，因此可以把导出的文件提交到 GitHub 仓库，让其他设备看到同一份公开记录。GitHub Pages 不会自动把浏览器中的新照片提交回仓库；当前需要把导出的 `data.json` 手动提交。下一步可以增加 GitHub API 提交，或改用带数据库的同步方案。

地图底图使用 OpenStreetMap，页面保留了版权署名。请遵守其瓦片服务使用政策，不要批量预下载地图瓦片。
