import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { MozhiNotebook, MozhiEditor, MozhiGraph } from "@mozhi/react";
import { newNote, countWords, parseWikiTitles } from "@mozhi/core";
import "./style.css";

function Example() {
  const [value, setValue] = useState("");
  const notes = useMemo(() => {
    if (!value.trim()) return [];
    const titles = ["当前文稿", ...parseWikiTitles(value).filter(t => t && t !== "当前文稿")];
    return titles.map((title, i) => ({ ...newNote(i, "editor", null, title),
      id: title, content: i === 0 ? value : "" }));
  }, [value]);
  const [selected, setSelected] = useState("");
  return <main>
    <header><b>墨知</b><span>组件接入示例</span></header>
    <h1>课程笔记</h1>
    <p>这个页面由外部应用管理。下方笔记本在本机独立保存，编辑器的文字则由本页接收。</p>
    <section><MozhiNotebook workspaceId="course-demo" height={540} features={{ ai: false }} /></section>
    <div className="pair">
      <div><h2>Markdown 编辑器 <small>{countWords(value)} 字</small></h2>
        <section><MozhiEditor value={value} onChange={setValue} /></section>
        <details><summary>查看本页收到的内容</summary><pre>{value}</pre></details>
      </div>
      <div><h2>知识图谱</h2>
        <section><MozhiGraph notes={notes} height={360}
          onSelectNote={setSelected} /></section>
        <p>{selected && notes.some(n => n.id === selected) ? "已选择 " + selected : "在旁边的编辑器中输入双链，图谱会随内容更新。"}</p>
      </div>
    </div>
  </main>;
}
createRoot(document.getElementById("demo")).render(<React.StrictMode><Example /></React.StrictMode>);
