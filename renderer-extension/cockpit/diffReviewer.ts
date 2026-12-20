// Patter v6.1 Zero-Dependency Unified Diff Parser & Interactive Line-by-Line Diff Reviewer
// Supports:
//  - Multi-file `diff --git` parsing + accurate oldLine / newLine counters + synthetic diff fallback
//  - Unified (line-by-line) and Split (side-by-side) review modes in light Suzhou Celadon palette
//  - Click any line to compose & save inline annotations (`ecosystem.fleetAnnotate`)
//  - Inline annotation rendering with stale detection (`annotation.stale` / `diffHash` check)
//  - ACP heterogeneous review panel with 1-click "采纳为逐行批注"
//  - Full Orca review-to-merge footer: Refresh Diff | ACP Review | Send Revision | Attest | Merge | Discard

interface P6DiffLine {
  id: string;
  kind: "context" | "add" | "delete";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

interface P6DiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: P6DiffLine[];
}

interface P6DiffFile {
  path: string;
  oldPath?: string;
  status: "modified" | "added" | "deleted" | "renamed" | "binary";
  additions: number;
  deletions: number;
  hunks: P6DiffHunk[];
  rawFallback?: string;
  canAnnotate: boolean;
}

function p6UnquoteGitPath(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return s;
}

function p6CleanDiffPath(raw: string): string {
  const unq = p6UnquoteGitPath(raw);
  if (unq === "/dev/null") return "";
  return unq.replace(/^[ab]\//, "");
}

function p6ParseHunksSafe(patchLines: string[], fileKey: string): { hunks: P6DiffHunk[]; additions: number; deletions: number } {
  const hunkRe = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;
  const hunks: P6DiffHunk[] = [];
  let current: P6DiffHunk | null = null;
  let oldLine = 1;
  let newLine = 1;
  let additions = 0;
  let deletions = 0;

  for (let i = 0; i < patchLines.length; i++) {
    const raw = patchLines[i];
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const hm = hunkRe.exec(line);
    if (hm) {
      oldLine = Number(hm[1]) || 1;
      newLine = Number(hm[3]) || 1;
      current = { header: line, oldStart: oldLine, newStart: newLine, lines: [] };
      hunks.push(current);
      continue;
    }
    if (!current) continue;
    if (line === "\\ No newline at end of file") continue;
    const prefix = line[0];
    if (prefix === "+") {
      additions += 1;
      current.lines.push({
        id: `${fileKey}:${hunks.length}:${current.lines.length}`,
        kind: "add",
        oldLine: null,
        newLine: newLine++,
        text: line.slice(1)
      });
    } else if (prefix === "-") {
      deletions += 1;
      current.lines.push({
        id: `${fileKey}:${hunks.length}:${current.lines.length}`,
        kind: "delete",
        oldLine: oldLine++,
        newLine: null,
        text: line.slice(1)
      });
    } else {
      const content = prefix === " " ? line.slice(1) : line;
      current.lines.push({
        id: `${fileKey}:${hunks.length}:${current.lines.length}`,
        kind: "context",
        oldLine: oldLine++,
        newLine: newLine++,
        text: content
      });
    }
  }
  return { hunks, additions, deletions };
}

function p6ParseUnifiedDiff(diffText: string, changedFiles: string[] = []): P6DiffFile[] {
  const text = String(diffText || "");
  if (!text.trim()) {
    return changedFiles.map((fp) => ({
      path: fp,
      status: "modified",
      additions: 0,
      deletions: 0,
      hunks: [],
      canAnnotate: true
    }));
  }

  const lines = text.split("\n");
  const blocks: string[][] = [];
  let cur: string[] = [];
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      if (cur.length > 0) blocks.push(cur);
      cur = [line];
    } else {
      cur.push(line);
    }
  }
  if (cur.length > 0) blocks.push(cur);

  const hasGitHeader = blocks.some((b) => b[0]?.startsWith("diff --git "));
  if (!hasGitHeader) {
    // Handle headerless / synthetic diff cleanly
    const fallbackPath = changedFiles[0] || "变更预览";
    const hasHunk = lines.some((l) => /^@@ -\d+/.test(l));
    if (hasHunk) {
      const parsed = p6ParseHunksSafe(lines, fallbackPath);
      return [{
        path: fallbackPath,
        status: "modified",
        additions: parsed.additions,
        deletions: parsed.deletions,
        hunks: parsed.hunks,
        canAnnotate: changedFiles.includes(fallbackPath)
      }];
    }
    let add = 0;
    let del = 0;
    const synthLines: P6DiffLine[] = lines.map((raw, idx) => {
      const clean = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
      if (clean.startsWith("+") && !clean.startsWith("+++")) {
        add += 1;
        return { id: `syn:${idx}`, kind: "add", oldLine: null, newLine: idx + 1, text: clean.slice(1) };
      }
      if (clean.startsWith("-") && !clean.startsWith("---")) {
        del += 1;
        return { id: `syn:${idx}`, kind: "delete", oldLine: idx + 1, newLine: null, text: clean.slice(1) };
      }
      return { id: `syn:${idx}`, kind: "context", oldLine: idx + 1, newLine: idx + 1, text: clean.startsWith(" ") ? clean.slice(1) : clean };
    });
    return [{
      path: fallbackPath,
      status: "modified",
      additions: add,
      deletions: del,
      hunks: [{ header: "@@ -1 +1 @@", oldStart: 1, newStart: 1, lines: synthLines }],
      canAnnotate: changedFiles.includes(fallbackPath)
    }];
  }

  const files: P6DiffFile[] = [];
  for (let bi = 0; bi < blocks.length; bi++) {
    const block = blocks[bi];
    if (!block[0]?.startsWith("diff --git ")) continue;
    let oldPath = "";
    let newPath = "";
    let status: P6DiffFile["status"] = "modified";
    let isBinary = false;

    const headerMatch = /^diff --git ("[^"]+"|\S+) ("[^"]+"|\S+)/.exec(block[0]);
    if (headerMatch) {
      oldPath = p6CleanDiffPath(headerMatch[1]);
      newPath = p6CleanDiffPath(headerMatch[2]);
    }

    for (const raw of block) {
      const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
      if (line.startsWith("@@ ")) break;
      if (line.startsWith("new file mode")) status = "added";
      else if (line.startsWith("deleted file mode")) status = "deleted";
      else if (line.startsWith("rename from ")) { status = "renamed"; oldPath = p6UnquoteGitPath(line.slice(12)); }
      else if (line.startsWith("rename to ")) { status = "renamed"; newPath = p6UnquoteGitPath(line.slice(10)); }
      else if (line.startsWith("--- ")) {
        const p = p6CleanDiffPath(line.slice(4));
        if (p) oldPath = p;
      } else if (line.startsWith("+++ ")) {
        const p = p6CleanDiffPath(line.slice(4));
        if (p) newPath = p;
      } else if (line.startsWith("Binary files ") || line === "GIT binary patch") {
        isBinary = true;
        status = "binary";
      }
    }

    const displayPath = newPath || oldPath || changedFiles[bi] || `file-${bi + 1}`;
    if (isBinary) {
      files.push({
        path: displayPath,
        oldPath: oldPath && oldPath !== displayPath ? oldPath : undefined,
        status: "binary",
        additions: 0,
        deletions: 0,
        hunks: [],
        canAnnotate: false
      });
      continue;
    }

    const parsed = p6ParseHunksSafe(block, displayPath);
    files.push({
      path: displayPath,
      oldPath: oldPath && oldPath !== displayPath ? oldPath : undefined,
      status,
      additions: parsed.additions,
      deletions: parsed.deletions,
      hunks: parsed.hunks,
      canAnnotate: changedFiles.length === 0 || changedFiles.includes(displayPath)
    });
  }

  // Append any changedFiles that had no hunk in truncated diffText
  for (const fp of changedFiles) {
    if (!files.some((f) => f.path === fp)) {
      files.push({
        path: fp,
        status: "modified",
        additions: 0,
        deletions: 0,
        hunks: [],
        canAnnotate: true
      });
    }
  }
  return files;
}

function createP6DiffReviewer(host: { React: HostReact67; jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown }) {
  const { React, jsx, jsxs } = host;

  function P6DiffReviewer(props: {
    fleetId: string;
    worker: P6FleetWorker | null;
    acpResult: P6AcpReviewResult | null;
    busyAction: string;
    onAnnotate: (filePath: string, lineNumber: number, comment: string) => Promise<void>;
    onRevision: () => Promise<void>;
    onRefreshDiff: () => Promise<void>;
    onAcpReview: () => Promise<void>;
    onAttest: () => Promise<void>;
    onMerge: (commitMessage: string) => Promise<void>;
    onDiscard: () => Promise<void>;
  }): HostElement67 {
    const [selectedFile, setSelectedFile] = React.useState("");
    const [diffMode, setDiffMode] = React.useState<"unified" | "split">("unified");
    const [composerLine, setComposerLine] = React.useState<{ filePath: string; lineNumber: number } | null>(null);
    const [commentDraft, setCommentDraft] = React.useState("");
    const [commitMsg, setCommitMsg] = React.useState("");
    const [savingNote, setSavingNote] = React.useState(false);

    const worker = props.worker;
    const files = worker ? p6ParseUnifiedDiff(worker.diffText, worker.changedFiles || []) : [];

    React.useEffect(() => {
      if (files.length > 0 && !files.some((f) => f.path === selectedFile)) {
        setSelectedFile(files[0].path);
      }
      setComposerLine(null);
      setCommentDraft("");
    }, [worker?.workerId, files.map((f) => f.path).join("|")]);

    if (!worker) {
      return jsxs("div", {
        className: "p6-diff-empty",
        children: [
          jsx("div", { style: { fontSize: 13.5, fontWeight: 600, color: "var(--p6-ink)", marginBottom: 4 }, children: "逐行 Diff 审阅器待命" }),
          jsx("div", { style: { fontSize: 12, color: "var(--p6-muted)" }, children: "点击中间分屏中的任意 Worker 卡片，即可在此逐行审阅隔离 Worktree 改动、点选行号写批注、退回定向修订或一键合并。" })
        ]
      });
    }

    const activeFile = files.find((f) => f.path === selectedFile) || files[0] || null;
    const annotations = Array.isArray(worker.annotations) ? worker.annotations : [];
    const freshAnnotations = annotations.filter(
      (a) => a.stale !== true && (!worker.diffHash || a.diffHash === worker.diffHash) && (worker.changedFiles || []).includes(a.filePath)
    );
    const canAnnotateWorker = worker.status === "awaiting_review" && Boolean(worker.diffHash);
    const isMerged = worker.reviewStatus === "merged" || worker.status === "completed";
    const isDiscarded = worker.reviewStatus === "discarded";
    const isAttestedOrAcpPassed = worker.reviewStatus === "attested" || worker.reviewStatus === "acp_passed";

    const submitAnnotation = async () => {
      if (!composerLine || !commentDraft.trim() || savingNote) return;
      setSavingNote(true);
      try {
        await props.onAnnotate(composerLine.filePath, composerLine.lineNumber, commentDraft.trim());
        setCommentDraft("");
        setComposerLine(null);
      } finally {
        setSavingNote(false);
      }
    };

    const renderAnnotationsForLine = (filePath: string, lineNum: number) => {
      const notes = annotations.filter((a) => a.filePath === filePath && a.lineNumber === lineNum);
      if (notes.length === 0) return null;
      return jsx("div", {
        className: "p6-diff-notes-wrap",
        children: notes.map((note) =>
          jsxs("div", {
            className: `p6-diff-note ${note.stale ? "is-stale" : ""}`,
            children: [
              jsxs("div", {
                className: "p6-diff-note__head",
                children: [
                  jsx("span", { className: "p6-seal p6-seal--sm", children: "注" }),
                  jsx("span", { className: "p6-num", style: { fontWeight: 600 }, children: `L${note.lineNumber}` }),
                  note.stale
                    ? jsx("span", { className: "p6-health-tag p6-health-tag--warn", children: "已过期 (Diff 已变)" })
                    : jsx("span", { className: "p6-health-tag", children: "待修订" })
                ]
              }),
              jsx("div", { className: "p6-diff-note__body", children: note.comment })
            ]
          }, note.id)
        )
      });
    };

    const renderComposerUnderLine = (filePath: string, lineNum: number) => {
      if (!composerLine || composerLine.filePath !== filePath || composerLine.lineNumber !== lineNum) return null;
      return jsxs("div", {
        className: "p6-diff-composer",
        "data-testid": "p6-diff-inline-composer",
        children: [
          jsxs("div", {
            style: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5, color: "var(--p6-muted)" },
            children: [
              jsx("span", { className: "p6-num", children: `对 ${filePath} 第 ${lineNum} 行添加审阅批注` }),
              jsx("button", { type: "button", className: "p6-btn p6-btn--xs p6-btn--ghost", onClick: () => setComposerLine(null), children: "取消" })
            ]
          }),
          jsx("textarea", {
            className: "p6-input p6-diff-composer__input",
            rows: 2,
            placeholder: "输入精准修改意见（提交后将随「退回修订」原样发回该 Worker 的隔离 Worktree）…",
            value: commentDraft,
            onChange: (e: { target: { value: string } }) => setCommentDraft(e.target.value)
          }),
          jsxs("div", {
            style: { display: "flex", justifyContent: "flex-end", gap: 6 },
            children: [
              jsx("button", {
                type: "button",
                className: "p6-btn p6-btn--xs p6-btn--primary",
                disabled: savingNote || !commentDraft.trim(),
                onClick: () => { void submitAnnotation(); },
                children: savingNote ? "保存中…" : "保存行内批注"
              })
            ]
          })
        ]
      });
    };

    return jsxs("div", {
      className: "p6-diff-reviewer",
      "data-testid": "p6-diff-reviewer",
      children: [
        // Top Worker Diff Summary Strip
        jsxs("div", {
          className: "p6-diff-head",
          children: [
            jsxs("div", {
              style: { minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
              children: [
                jsxs("div", {
                  style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
                  children: [
                    jsx("strong", { style: { fontSize: 13 }, children: worker.title }),
                    worker.branchName ? jsx("span", { className: "p6-branch-chip p6-num", children: worker.branchName }) : null,
                    worker.diffHash ? jsx("span", { className: "p6-health-tag p6-health-tag--muted p6-num", children: `#${worker.diffHash.slice(0, 8)}` }) : null
                  ]
                }),
                jsx("div", {
                  style: { fontSize: 11.2, color: "var(--p6-muted)" },
                  children: canAnnotateWorker
                    ? "点击任意代码行号即可添加行内批注；批注将绑定当前 Diff 摘要。"
                    : isMerged
                      ? "该分支变更已通过审批并合并到主分支。"
                      : isDiscarded
                        ? "该分支与工作目录已丢弃。"
                        : "待 Worker 执行完成并进入「待审阅」后，可点击代码行写批注或执行合并。"
                })
              ]
            }),
            jsxs("div", {
              className: "p6-seg",
              style: { flexShrink: 0, width: "auto" },
              children: [
                jsx("button", { type: "button", className: `p6-seg__btn ${diffMode === "unified" ? "is-active" : ""}`, style: { padding: "0 9px" }, onClick: () => setDiffMode("unified"), children: "逐行" }),
                jsx("button", { type: "button", className: `p6-seg__btn ${diffMode === "split" ? "is-active" : ""}`, style: { padding: "0 9px" }, onClick: () => setDiffMode("split"), children: "对照" })
              ]
            })
          ]
        }),

        // File Selector Strip
        files.length > 0 ? jsx("div", {
          className: "p6-diff-files",
          children: files.map((f) => {
            const noteCnt = annotations.filter((a) => a.filePath === f.path && !a.stale).length;
            return jsxs("button", {
              type: "button",
              className: `p6-diff-file-tab ${activeFile?.path === f.path ? "is-active" : ""}`,
              onClick: () => setSelectedFile(f.path),
              title: f.path,
              children: [
                jsx("span", { className: "p6-diff-file-tab__name p6-num", children: f.path.split("/").pop() || f.path }),
                f.additions > 0 ? jsx("span", { className: "p6-diff-stat-add p6-num", children: `+${f.additions}` }) : null,
                f.deletions > 0 ? jsx("span", { className: "p6-diff-stat-del p6-num", children: `-${f.deletions}` }) : null,
                noteCnt > 0 ? jsx("span", { className: "p6-diff-note-badge p6-num", children: `${noteCnt}注` }) : null
              ]
            }, f.path);
          })
        }) : null,

        // ACP Heterogeneous Review Banner (when run)
        props.acpResult ? jsxs("div", {
          className: `p6-acp-banner ${props.acpResult.passed ? "is-pass" : "is-block"}`,
          children: [
            jsxs("div", {
              style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 },
              children: [
                jsx("strong", {
                  style: { fontSize: 12.2 },
                  children: `异源 AI 审阅 (${props.acpResult.reviewerModel}) · ${props.acpResult.passed ? "通过" : `发现 ${props.acpResult.blockingIssues.length} 项阻塞意见`}`
                }),
                jsx("span", { className: `p6-health-tag ${props.acpResult.passed ? "" : "p6-health-tag--warn"}`, children: props.acpResult.passed ? "已满足合并审阅条件" : "建议采纳并修订" })
              ]
            }),
            props.acpResult.summary ? jsx("div", { style: { fontSize: 11.8, color: "var(--p6-ink)" }, children: props.acpResult.summary }) : null,
            props.acpResult.suggestions.length > 0 ? jsx("div", {
              style: { display: "flex", flexDirection: "column", gap: 5, marginTop: 4 },
              children: props.acpResult.suggestions.map((sug) =>
                jsxs("div", {
                  className: "p6-acp-sug",
                  children: [
                    jsxs("div", {
                      style: { minWidth: 0, flex: 1 },
                      children: [
                        sug.filePath ? jsx("span", { className: "p6-num", style: { fontSize: 11, fontWeight: 600, color: "var(--p6-primary)", marginRight: 6 }, children: `${sug.filePath}:${sug.lineNumber}` }) : null,
                        jsx("span", { style: { fontSize: 11.8 }, children: sug.comment })
                      ]
                    }),
                    canAnnotateWorker && sug.filePath ? jsx("button", {
                      type: "button",
                      className: "p6-btn p6-btn--xs p6-btn--primary",
                      onClick: () => { void props.onAnnotate(sug.filePath, sug.lineNumber || 1, `[ACP/${sug.reviewerModel || "审阅"}] ${sug.comment}`); },
                      children: "+ 采纳为批注"
                    }) : null
                  ]
                }, sug.id)
              )
            }) : null
          ]
        }) : null,

        // Diff Code Body
        jsx("div", {
          className: "p6-diff-body",
          children: !activeFile ? jsx("div", {
            className: "p6-diff-empty",
            children: "当前工作区尚未产生文件变更（或点击下方「刷新 Diff」重新收集）。"
          }) : activeFile.status === "binary" ? jsx("div", {
            className: "p6-diff-empty",
            children: `二进制文件变更（${activeFile.path}），不支持逐行文本批注。`
          }) : activeFile.hunks.length === 0 ? jsxs("div", {
            className: "p6-diff-empty",
            children: [
              jsx("div", { style: { fontWeight: 600, marginBottom: 4 }, children: activeFile.path }),
              jsx("div", { style: { fontSize: 12, color: "var(--p6-muted)" }, children: "该文件无文本行差异，或尚未点击「刷新 Diff」拉取完整差异。" }),
              canAnnotateWorker && activeFile.canAnnotate ? jsx("button", {
                type: "button",
                className: "p6-btn p6-btn--xs",
                style: { marginTop: 8 },
                onClick: () => setComposerLine({ filePath: activeFile.path, lineNumber: 1 }),
                children: "+ 对第 1 行添加批注"
              }) : null,
              renderComposerUnderLine(activeFile.path, 1),
              renderAnnotationsForLine(activeFile.path, 1)
            ]
          }) : activeFile.hunks.map((hunk, hi) =>
            jsxs("div", {
              className: "p6-diff-hunk",
              children: [
                jsx("div", { className: "p6-diff-hunk__head p6-num", children: hunk.header }),
                diffMode === "unified" ? hunk.lines.map((ln) => {
                  const anchorLine = ln.newLine ?? ln.oldLine ?? 1;
                  const clickable = canAnnotateWorker && activeFile.canAnnotate;
                  return jsxs("div", {
                    className: "p6-diff-row-wrap",
                    children: [
                      jsxs("div", {
                        className: `p6-diff-row p6-diff-row--${ln.kind} ${clickable ? "is-clickable" : ""}`,
                        onClick: clickable ? () => setComposerLine({ filePath: activeFile.path, lineNumber: anchorLine }) : undefined,
                        title: clickable ? `点击对第 ${anchorLine} 行添加审阅批注` : undefined,
                        children: [
                          jsx("span", { className: "p6-diff-ln p6-num", children: ln.oldLine !== null ? String(ln.oldLine) : "" }),
                          jsx("span", { className: "p6-diff-ln p6-num", children: ln.newLine !== null ? String(ln.newLine) : "" }),
                          jsx("span", { className: "p6-diff-sign p6-num", children: ln.kind === "add" ? "+" : ln.kind === "delete" ? "−" : " " }),
                          jsx("code", { className: "p6-diff-code p6-num", children: ln.text || " " }),
                          clickable ? jsx("span", { className: "p6-diff-add-hint", children: "+ 批注" }) : null
                        ]
                      }),
                      renderComposerUnderLine(activeFile.path, anchorLine),
                      renderAnnotationsForLine(activeFile.path, anchorLine)
                    ]
                  }, ln.id);
                }) : hunk.lines.map((ln) => {
                  const anchorLine = ln.newLine ?? ln.oldLine ?? 1;
                  const clickable = canAnnotateWorker && activeFile.canAnnotate;
                  const leftText = ln.kind === "add" ? "" : ln.text;
                  const rightText = ln.kind === "delete" ? "" : ln.text;
                  return jsxs("div", {
                    className: "p6-diff-row-wrap",
                    children: [
                      jsxs("div", {
                        className: `p6-diff-split ${clickable ? "is-clickable" : ""}`,
                        onClick: clickable ? () => setComposerLine({ filePath: activeFile.path, lineNumber: anchorLine }) : undefined,
                        children: [
                          jsxs("div", {
                            className: `p6-diff-split__cell ${ln.kind === "delete" ? "p6-diff-row--delete" : ""}`,
                            children: [
                              jsx("span", { className: "p6-diff-ln p6-num", children: ln.oldLine !== null ? String(ln.oldLine) : "" }),
                              jsx("code", { className: "p6-diff-code p6-num", children: leftText || " " })
                            ]
                          }),
                          jsxs("div", {
                            className: `p6-diff-split__cell ${ln.kind === "add" ? "p6-diff-row--add" : ""}`,
                            children: [
                              jsx("span", { className: "p6-diff-ln p6-num", children: ln.newLine !== null ? String(ln.newLine) : "" }),
                              jsx("code", { className: "p6-diff-code p6-num", children: rightText || " " })
                            ]
                          })
                        ]
                      }),
                      renderComposerUnderLine(activeFile.path, anchorLine),
                      renderAnnotationsForLine(activeFile.path, anchorLine)
                    ]
                  }, ln.id);
                })
              ]
            }, `${activeFile.path}:h${hi}`)
          )
        }),

        // Sticky Orca Action Footer
        jsxs("div", {
          className: "p6-diff-foot",
          children: [
            !isMerged && !isDiscarded ? jsx("input", {
              className: "p6-input",
              style: { height: 28, fontSize: 11.8, width: "100%" },
              placeholder: `合并提交说明（选填，默认：fleet: merge ${worker.taskId}）`,
              value: commitMsg,
              onChange: (e: { target: { value: string } }) => setCommitMsg(e.target.value)
            }) : null,
            jsxs("div", {
              className: "p6-diff-foot__btns",
              children: [
                jsx("button", {
                  type: "button",
                  className: "p6-btn p6-btn--xs",
                  disabled: Boolean(props.busyAction) || isDiscarded,
                  onClick: () => { void props.onRefreshDiff(); },
                  children: props.busyAction === "collect" ? "收集中…" : "刷新 Diff"
                }),
                jsx("button", {
                  type: "button",
                  className: "p6-btn p6-btn--xs",
                  disabled: Boolean(props.busyAction) || isMerged || isDiscarded || !worker.diffHash,
                  onClick: () => { void props.onAcpReview(); },
                  children: props.busyAction === "acp_review" ? "异源审阅中…" : "异源 AI 审阅"
                }),
                jsx("button", {
                  type: "button",
                  className: `p6-btn p6-btn--xs ${freshAnnotations.length > 0 ? "p6-btn--primary" : ""}`,
                  disabled: Boolean(props.busyAction) || freshAnnotations.length === 0 || !canAnnotateWorker,
                  onClick: () => { void props.onRevision(); },
                  children: props.busyAction === "revision" ? "修订中…" : `退回修订 (${freshAnnotations.length} 注)`
                }),
                jsx("button", {
                  type: "button",
                  className: `p6-btn p6-btn--xs ${isAttestedOrAcpPassed ? "" : "p6-btn--primary"}`,
                  disabled: Boolean(props.busyAction) || isMerged || isDiscarded || !worker.worktreePath,
                  onClick: () => { void props.onAttest(); },
                  children: props.busyAction === "attest" ? "确认中…" : isAttestedOrAcpPassed ? "✓ 已确认审阅" : "确认审阅 (Attest)"
                }),
                jsx("button", {
                  type: "button",
                  className: "p6-btn p6-btn--xs p6-btn--primary",
                  disabled: Boolean(props.busyAction) || isMerged || isDiscarded || !worker.worktreePath,
                  onClick: () => { void props.onMerge(commitMsg.trim() || `fleet: merge ${worker.taskId}`); },
                  children: props.busyAction === "merge" ? "合并中…" : isMerged ? "已合并" : "合并到主分支"
                }),
                jsx("button", {
                  type: "button",
                  className: "p6-btn p6-btn--xs p6-btn--ghost",
                  style: { color: "var(--p6-vermilion)" },
                  disabled: Boolean(props.busyAction) || isDiscarded || !worker.worktreePath,
                  onClick: () => { void props.onDiscard(); },
                  children: props.busyAction === "discard" ? "丢弃中…" : "丢弃分支"
                })
              ]
            })
          ]
        })
      ]
    });
  }

  return { P6DiffReviewer, p6ParseUnifiedDiff };
}
