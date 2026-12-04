# 足迹地图（Travel Atlas）

这是一个适合 GitHub Pages 的静态足迹地图原型，支持：

- Leaflet + OpenStreetMap 地图
- 地图点击选点
- 中国城市/地点搜索
- 地点名称、日期、多张照片
- 浏览器本地保存
- 导入 / 导出 `data.json`
- 电脑与手机响应式布局

## 本地预览

在项目目录执行：

```bash
python -m http.server 8000
```

然后打开 <http://localhost:8000>。由于使用了 ES module 和地图 CDN，不建议直接双击 `index.html`。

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
