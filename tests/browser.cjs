// Run against local servers only, in a fresh ephemeral Chromium profile.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const app = process.env.MOZHI_WEB || "http://127.0.0.1:5379";
const demo = process.env.MOZHI_DEMO || "http://127.0.0.1:5380";
const button = (root, name) => root.getByRole("button", { name, exact: true });
const scene = {
  pngId: "do-not-overwrite", background: "#ffffff",
  shapes: [{ id: "sample", type: "rect", x: 30, y: 50, w: 130, h: 70, strokeWidth: 2, fill: "#fffdf8", stroke: "#23262e", text: "共同绘制" }],
};
const file = (name, data) => ({ name, mimeType:"application/json", buffer:Buffer.from(JSON.stringify(data)) });

async function hasHighlight(canvas, x, y) {
  return canvas.evaluate(async (el, [x, y]) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const data = el.getContext("2d").getImageData(x - 4, y - 4, 9, 9).data;
    return data.some((red, i) => i % 4 === 0 && red - data[i + 1] > 35);
  }, [x, y]);
}

async function checkPen(page, root) {
  const pen = button(root, "画笔 (P)");
  const pointer = button(root, "选择 / 移动 (V)");
  const appearance = root.getByRole("complementary", { name: "外观" });
  await appearance.waitFor();
  await pen.click();
  await appearance.getByText("线条粗细").waitFor();
  assert.equal(await appearance.getByText("填充颜色").count(), 0);
  const canvas = root.locator("canvas:visible");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const draw = async (offset) => {
    const x = box.x + box.width * 0.3;
    const y = box.y + box.height * offset;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + 24, { steps: 6 });
    await page.mouse.up();
  };
  await draw(0.3);
  await root.getByText(/^1 个对象/).waitFor();
  assert.equal(await pen.getAttribute("aria-pressed"), "true", "画完第一笔应保持画笔工具");
  await draw(0.5);
  await root.getByText(/^2 个对象/).waitFor();
  await button(root, "撤销").click();
  await root.getByText(/^1 个对象/).waitFor();
  await button(root, "重做").click();
  await root.getByText(/^2 个对象/).waitFor();
  assert.equal(await pen.getAttribute("aria-pressed"), "true");
  await page.keyboard.press("v");
  assert.equal(await pointer.getAttribute("aria-pressed"), "true");
  await button(root, "矩形").click();
  await appearance.getByText("填充颜色").waitFor();
  await draw(0.7);
  await root.getByText(/^3 个对象/).waitFor();
  assert.equal(await pointer.getAttribute("aria-pressed"), "true");
  const layers = appearance.getByRole("group", { name: "图层" });
  await layers.getByText("3 / 3").waitFor();
  await button(layers, "置底").click();
  await layers.getByText("1 / 3").waitFor();
  await button(layers, "上移一层").click();
  await layers.getByText("2 / 3").waitFor();
  await button(layers, "下移一层").click();
  await button(layers, "置顶").click();
  await layers.getByText("3 / 3").waitFor();
  await page.mouse.click(box.x + box.width * .3 + 45, box.y + box.height * .3 + 12);
  await layers.getByText("1 / 3").waitFor();
  assert.ok(await hasHighlight(canvas, box.width * .3 + 25, box.height * .3 + 7), "单击笔迹后应沿笔迹高亮");
  await button(layers, "置顶").click();
  await layers.getByText("3 / 3").waitFor();
  await button(root, "撤销").click();
  await pen.click();
  assert.equal(await layers.count(), 0);
  // Start off-grid and draw through the rectangle's top and bottom edges.
  const x = Math.round(box.x + box.width * 0.3) + 40;
  const y = Math.round(box.y + box.height / 2) + 36;
  const rectangleEdges = () => canvas.evaluate(async (el, x) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const top = Math.floor(el.height * 0.6);
    const column = el.getContext("2d").getImageData(x, top, 1, el.height - top).data;
    const edges = [];
    for (let i = 4; i < column.length; i += 4) {
      if (column[i] < 100 && column[i - 4] >= 100) edges.push(top + i / 4);
    }
    return edges;
  }, x - box.x + 20);
  const before = await rectangleEdges();
  assert.equal(before.length, 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height * 0.8, { steps: 10 });
  const checkStroke = async () => {
    const pixels = await canvas.evaluate(async (el, { x, y }) => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const ctx = el.getContext("2d");
      const start = ctx.getImageData(x - 1, y - 1, 3, 3).data;
      const region = ctx.getImageData(x - 60, y - 12, 130, el.height - y).data;
      return {
        ink: start.some((v, i) => i % 4 === 0 && v < 100),
        handles: region.some((v, i) => i % 4 === 0 && v > region[i + 1] + 80),
      };
    }, { x: x - box.x, y: y - box.y });
    assert.deepEqual(pixels, { ink: true, handles: false }, "画笔应从实际落点起笔，绘制时不显示红色选框");
  };
  await checkStroke();
  await page.mouse.up();
  await root.getByText(/^4 个对象/).waitFor();
  await checkStroke();
  assert.deepEqual(await rectangleEdges(), before, "画笔穿过矩形时应保持原有边框位置");
  const eraser = button(root, "橡皮擦");
  const rail = root.getByRole("group", { name: "工具栏清除模式" });
  assert.equal(await rail.count(), 0);
  assert.equal(await eraser.getAttribute("title"), "橡皮擦");
  await page.keyboard.press("e");
  assert.equal(await eraser.getAttribute("aria-pressed"), "true");
  const modes = root.getByRole("group", { name: "外观清除模式" });
  assert.equal(await button(rail, "局部清除").getAttribute("aria-pressed"), "true");
  const cutY = Math.round(box.y + box.height * 0.63);
  const sampleInk = () => canvas.evaluate(async (el, { x, y }) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const ctx = el.getContext("2d");
    return [-18, 0, 18].map(dy => ctx.getImageData(x - 1, y + dy, 3, 1).data.some((v, i) => i % 4 === 0 && v < 100));
  }, { x: x - box.x, y: cutY - box.y });
  await page.mouse.move(x - 30, cutY);
  await page.mouse.down();
  await page.mouse.move(x + 30, cutY);
  await page.mouse.up();
  await root.getByText(/^5 个对象/).waitFor();
  assert.deepEqual(await sampleInk(), [true, false, true], "快速擦过时只应擦掉中段");
  await button(root, "撤销").click();
  await root.getByText(/^4 个对象/).waitFor();
  assert.deepEqual(await sampleInk(), [true, true, true]);
  const size = root.getByRole("group", { name: "橡皮擦粗细" }).getByRole("slider");
  assert.equal(await size.getAttribute("aria-valuenow"), "20");
  assert.equal(await appearance.getByText("线条粗细").count(), 0);
  await size.press("End");
  assert.equal(await size.getAttribute("aria-valuenow"), "60");
  await page.mouse.click(x, cutY);
  await root.getByText(/^5 个对象/).waitFor();
  assert.deepEqual(await sampleInk(), [false, false, false], "调大橡皮擦后应扩大擦除范围");
  await button(root, "撤销").click();
  await size.press("Home");
  assert.equal(await size.getAttribute("aria-valuenow"), "4");
  await page.mouse.click(x + 24, box.y + (before[0] + before[1]) / 2);
  await root.getByText(/^3 个对象/).waitFor();
  assert.deepEqual(await rectangleEdges(), [], "单击矩形应删除整个形状");
  await button(rail, "全局清除").click();
  await pointer.click();
  assert.equal(await rail.count(), 0);
  await eraser.click();
  assert.equal(await button(rail, "全局清除").getAttribute("aria-pressed"), "true");
  assert.equal(await button(modes, "全局清除").getAttribute("aria-pressed"), "true");
  assert.equal(await size.count(), 0);
  await page.mouse.click(x, cutY);
  await root.getByText(/^2 个对象/).waitFor();
  assert.deepEqual(await sampleInk(), [false, false, false], "全局清除应删除命中的整笔");
  await button(root, "撤销").click();
  await root.getByText(/^3 个对象/).waitFor();
  assert.deepEqual(await sampleInk(), [true, true, true]);
  await button(modes, "局部清除").click();
  assert.equal(await button(rail, "局部清除").getAttribute("aria-pressed"), "true");
  assert.equal(await size.getAttribute("aria-valuenow"), "4");
  await button(root, "清空画布").click();
  await root.getByText(/^0 个对象/).waitFor();
  console.log("OK continuous pen, per-stroke undo/redo, manual tool switch and one-shot rectangle");
}

async function checkLabels(page) {
  const text = "框内长文字自动换行，保留原文。\n第二行包含 ABC123 和中文。";
  const canvas = page.locator("canvas:visible");
  const { width, height } = await canvas.boundingBox();
  const edge = () => hasHighlight(canvas, width / 2 - 130, height / 2);
  await canvas.click();
  const editor = page.getByLabel("图形文字输入");
  await editor.fill(text);
  assert.ok(await edge(), "输入文字时选中的矩形应保持高亮");
  await editor.press("Enter");
  await canvas.click({ position: { x: 40, y: 80 } });
  assert.equal(await edge(), false, "点击空白处应清除高亮");
  await canvas.click();
  await page.waitForFunction(value => document.querySelector('textarea[aria-label="图形文字输入"]')?.value === value, text);
  await editor.press("Enter");
  const failures = await page.evaluate(async text => {
    const { BOX_TYPES, drawShape, sceneToSvg } = await import("/packages/react/src/lib/drawing.ts");
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    ctx.canvas.width = 400;
    ctx.canvas.height = 320;
    const pixels = () => ctx.getImageData(0, 0, 400, 320).data;
    return BOX_TYPES.filter(type => {
      const shape = { id: "label", type, x: 80, y: 80, w: 240, h: 160, strokeWidth: 2,
        stroke: "#000000", fill: "#ffffff", fontSize: 48, rot: 12 };
      ctx.clearRect(0, 0, 400, 320);
      drawShape(ctx, shape);
      const empty = pixels();
      ctx.clearRect(0, 0, 400, 320);
      const labelled = { ...shape, text, textColor: "#2f7d6e" };
      drawShape(ctx, labelled);
      const filled = pixels();
      let ink = 0;
      for (let i = 0; i < filled.length; i += 4) {
        if (filled[i + 3] > empty[i + 3]) return true;
        if (filled[i] < empty[i]) ink++;
      }
      const svg = sceneToSvg({ shapes: [labelled], background: "#ffffff" });
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      if (doc.querySelector("text")?.getAttribute("fill") !== labelled.textColor) return true;
      const rows = doc.querySelectorAll("tspan");
      return !ink || rows.length <= 2 || Array.from(rows, row => row.textContent).join("") !== text.replaceAll("\n", "");
    });
  }, text);
  assert.deepEqual(failures, [], "旋转后文字应留在各图形内，SVG 应保留所有文字");
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.MOZHI_BROWSER || undefined });
  const p = await browser.newPage({ viewport: { width: 1360, height: 820 }, acceptDownloads: true });
  p.setDefaultTimeout(7200);
  const errors = [];
  p.on("pageerror", e => { console.error(e.message.slice(0,250)); errors.push(e.message); });
  p.on("console", m => { if (m.type() === "error") console.log("console:",m.text().slice(0,140)); });
  p.on("dialog", d => d.accept());
  fs.mkdirSync(".test-results", {recursive:true});
  try {
    await p.goto(app);
    await p.getByText("开始你的写作", {exact:true}).waitFor();
    assert.equal(await p.getByLabel("笔记正文", {exact:true}).count(), 0);
    const counts = await p.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("mozhi-db");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const stores = ["notes", "folders", "attachments"];
      const tx = db.transaction(stores, "readonly");
      try {
        return await Promise.all(stores.map(name => new Promise((resolve, reject) => {
          const count = tx.objectStore(name).count();
          count.onsuccess = () => resolve(count.result);
          count.onerror = () => reject(count.error);
        })));
      } finally { db.close(); }
    });
    assert.deepEqual(counts, [0, 0, 0]);
    console.log("OK new browser has no notes, folders or attachments");
    await button(p,"新建笔记").first().click();
    const legacy = await p.evaluate(async () => {
      const databases = await indexedDB.databases();
      return databases.filter(db => db.name === "mozhi-db").map(db => db.version);
    });
    assert.deepEqual(legacy,[2]);
    await p.getByLabel("笔记正文",{exact:true}).waitFor();
    await p.route("**/functions/v1/app/ai", route => route.fulfill({ status: 503, json: { code:"ai_not_configured" } }));
    await p.route("**/models", route => route.fulfill({json:{data:[{id:"mock-local"}]}}));
    await p.evaluate(() => localStorage.setItem("mozhi-ai-models", JSON.stringify({activeId:"builtin",models:[
      { id:"mock", name:"本地测试模型", model:"mock-local", baseUrl:"http://127.0.0.1:11434/v1", apiKey:"" }
    ]})));
    await button(p,"AI 助手").click();
    assert.equal(await button(p,"切换模型").count(),0);
    assert.equal(await button(p,"AI 设置").count(),0);
    await button(p,"大模型管理").click();
    await button(p,"使用模型 本地测试模型").click();
    await p.getByRole("dialog").getByText("使用中",{exact:true}).waitFor();
    await button(p,"完成").click();
    assert.match(await button(p,"大模型管理").getAttribute("title"),/本地测试模型/);
    await p.screenshot({path:".test-results/model.png"});
    await button(p,"大模型管理").click();
    await button(p,"使用内置云端 AI").click();
    await button(p,"删除模型 本地测试模型").click();
    await button(p,"添加模型").click();
    await p.getByText("模型 Model",{exact:true}).waitFor();
    await p.keyboard.press("Escape");
    await button(p,"关闭 AI 助手").click();
    console.log("OK model management");
    await button(p,"画图").click();
    await checkPen(p, p);
    const open = button(p,"打开");
    const png = button(p,"导出 PNG");
    assert.ok((await open.boundingBox()).y < (await png.boundingBox()).y);
    const choose = async (input) => {
      const picker = p.waitForEvent("filechooser");
      await open.click();
      await (await picker).setFiles(input);
    };
    const box = { ...scene.shapes[0], text: "", x: 0, y: 0, w: 100, h: 80 };
    await choose(file("layers.json", { background: "#ffffff", shapes: [
      { ...box, id: "back", fill: "#ff0000" },
      { ...box, id: "front", x: 50, fill: "#0000ff" },
    ] }));
    await p.getByText(/^2 个对象/).waitFor();
    const drawing = p.locator("canvas:visible");
    const centerColor = () => drawing.evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [...el.getContext("2d").getImageData(el.width / 2, el.height / 2, 1, 1).data].slice(0, 3);
    });
    assert.deepEqual(await centerColor(), [0, 0, 255]);
    await drawing.click();
    await button(p, "置底").click();
    assert.deepEqual(await centerColor(), [255, 0, 0]);
    await button(p, "撤销").click();
    assert.deepEqual(await centerColor(), [0, 0, 255]);
    await button(p, "重做").click();
    assert.deepEqual(await centerColor(), [255, 0, 0]);
    await choose(file("sample.json",scene));
    await p.getByText(/1 个对象/).waitFor();
    await checkLabels(p);
    const colors = ["线条颜色 #bf3b2b", "填充颜色 #2f7d6e", "文字颜色 #ffffff"];
    await button(p, colors[0]).click();
    assert.equal(await button(p, "文字颜色 #23262e").getAttribute("aria-pressed"), "true", "旧图修改边框应保留原文字颜色");
    await button(p, colors[1]).click();
    await button(p, colors[2]).click();
    const checkColors = async () => {
      for (const name of colors) assert.equal(await button(p, name).getAttribute("aria-pressed"), "true", name);
    };
    await checkColors();
    await p.screenshot({path:".test-results/drawing.png", animations:"disabled"});
    await choose(file("invalid.json",{ shapes:[{type:"unknown"}] }));
    await p.getByText(/无法识别画图/).first().waitFor();
    await p.getByText(/1 个对象/).waitFor();
    const download = p.waitForEvent("download");
    await png.click();
    const bytes = fs.readFileSync(await (await download).path());
    assert.ok(bytes.includes(Buffer.from("MoZhi.Scene")));
    assert.ok(!bytes.includes(Buffer.from("do-not-overwrite")));
    await p.getByRole("switch", {name:"PNG 保留可编辑图形"}).click();
    const flatDownload = p.waitForEvent("download");
    await png.click();
    const flattened = fs.readFileSync(await (await flatDownload).path());
    assert.ok(!flattened.includes(Buffer.from("MoZhi.Scene")));
    const pixels = await p.evaluate(async base64 => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.canvas.width = image.width;
      ctx.canvas.height = image.height;
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      const seen = new Set();
      for (let i = 0; i < data.length; i += 4) seen.add(data[i] * 65536 + data[i + 1] * 256 + data[i + 2]);
      return [0xbf3b2b, 0x2f7d6e, 0xffffff].every(c => seen.has(c));
    }, flattened.toString("base64"));
    assert.ok(pixels, "PNG 应分别绘制边框、填充和文字颜色");
    await button(p,"清空画布").click();
    await choose({ name:"share.png", mimeType:"image/png", buffer:bytes });
    await p.getByText(/1 个对象/).waitFor();
    await drawing.click();
    await checkColors();
    await p.keyboard.press("Enter");
    const plain = flattened;
    await choose({ name:"flat.png", mimeType:"image/png", buffer:plain });
    await p.getByText(/底图 · 0 个对象/).waitFor();
    await button(p,"撤销").click();
    await p.getByText(/1 个对象/).waitFor();
    await button(p,"插入到笔记").click();
    await p.locator("img.mozhi-draw").last().waitFor();
    await p.reload();
    await p.locator("img.mozhi-draw").last().click();
    await p.getByText(/1 个对象/).waitFor();
    await drawing.click();
    await checkColors();
    console.log("OK open, reject invalid, PNG roundtrip, flat image, undo, save and reopen");
    await p.goto(demo);
    const editor = p.frameLocator('iframe[title="墨知编辑器"]');
    const input = editor.getByLabel("笔记正文",{exact:true});
    await input.waitFor();
    await input.fill("外部页面的内容");
    await input.press("End");
    await input.pressSequentially("12345");
    assert.equal(await p.locator("pre").textContent(),"外部页面的内容12345");
    await p.frameLocator('iframe[title="墨知知识图谱"]').locator("canvas").waitFor();
    const book = p.frameLocator('iframe[title="墨知笔记"]');
    assert.equal(await button(book,"AI 助手").count(),0);
    await button(book,"新建笔记").first().click();
    await book.getByLabel("笔记正文",{exact:true}).fill("书内保存");
    await p.waitForTimeout(300);
    await p.reload();
    assert.equal(await book.getByLabel("笔记正文",{exact:true}).inputValue(),"书内保存");
    await p.screenshot({path:".test-results/demo.png", fullPage:true});
    console.log("OK packaged notebook, controlled editor and graph in host");
    await p.goto(app + "/examples/html-demo/index.html");
    const embedded = p.frameLocator("mozhi-notebook iframe");
    await button(embedded,"画图").waitFor();
    await p.evaluate(() => {
      const host = document.createElement("mozhi-notebook");
      host.setAttribute("workspace-id","second");
      host.setAttribute("theme","dark");
      document.body.append(host);
    });
    const second = p.frameLocator("mozhi-notebook:nth-of-type(2) iframe");
    const first = p.frameLocator("mozhi-notebook:first-of-type iframe");
    await button(second,"新建笔记").first().click();
    await second.getByLabel("笔记正文",{exact:true}).fill("第二实例");
    assert.equal(await first.getByLabel("笔记正文",{exact:true}).count(),0);
    assert.equal(await second.locator("html").getAttribute("data-theme"),"dark");
    assert.equal(await first.locator("html").getAttribute("data-theme"),"light");
    assert.equal(await p.locator("html").getAttribute("data-theme"),null);
    await p.evaluate(()=>document.querySelectorAll("mozhi-notebook")[1].remove());
    await button(first,"画图").click();
    await button(first,"打开").waitFor();
    await checkPen(p, first);
    await p.evaluate(async () => {
      const { mountMozhi } = await import("/packages/react/dist/embed.js");
      const { createMemoryStorage } = await import("/packages/core/dist/index.js");
      const target = document.createElement("div");
      target.style.height = "640px";
      document.body.append(target);
      const storage = createMemoryStorage();
      window.readExternal = () => storage.loadAll();
      window.externalBook = mountMozhi(target, {mode:"notebook",workspaceId:"custom", storage,
        title:"外部存储测试", features:{ sidebar:false, drawing:false, graph:false, export:false },
        aiEndpoint: "/mock-ai", onNoteChange: note => { window.lastNote = note; }});
    });
    const custom = p.frameLocator('iframe[title="外部存储测试"]');
    await button(custom, "新建笔记").first().click();
    await custom.getByLabel("笔记正文",{exact:true}).fill("外部数据");
    await p.waitForFunction(async () => (await window.readExternal()).notes[0]?.content === "外部数据");
    assert.equal(await p.evaluate(() => window.lastNote.content),"外部数据");
    assert.equal(await button(custom, "画图").count(),0);
    assert.equal(await button(custom, "知识图谱").count(),0);
    await p.route("**/mock-ai", route => route.fulfill({ contentType:"text/event-stream",
      body: "event: delta\ndata: {\"text\":\"模拟回复\"}\n\nevent: done\ndata: {\"text\":\"模拟回复\"}\n\n" }));
    await button(custom, "AI 助手").click();
    await custom.getByLabel("自由对话输入",{exact:true}).fill("测试");
    await button(custom, "发送").click();
    await custom.getByText("模拟回复",{exact:true}).first().waitFor();
    await p.evaluate(() => window.externalBook.destroy());
    console.log("OK custom storage, change event, feature flags and mock AI endpoint");
    assert.deepEqual(errors,[]);
    console.log("OK HTML element, multiple instances, theme and data isolation, disposal");
  } catch (e) {
    await p.screenshot({path:".test-results/error.png"});
    throw e;
  } finally { await browser.close(); }
}
run().catch(e => {console.error(e);process.exitCode=1;});
