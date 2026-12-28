'use strict'
// Keep the host's operation lock, refresh cycle and IPC entry points. The
// original controller expects every failure to throw. Some IPC handlers
// resolve with {ok:false} instead, including cancellation of a folder picker.
module.exports=hook=>{
 const page='function P6SkillsAgentsPage(props) {'
 hook(page,`const Catalog = PatterHome.createCatalog(host.React,PatterHome.BridgeIcon(host.React));
    `+page+`
        const [catalogSource,setCatalogSource] = React.useState(null);`)
 const loaded='setHubItems(items);\n                    setHubLoaded(true);'
 hook(loaded,loaded+`
                    setCatalogSource({
                        query:q?.trim() || "",
                        source:q?.trim() ? result?.fromGitHub ? "github" : "cache" : "index",
                        message:result?.message
                    });`)
 for(const [call,fallback] of [
  ['agents.launchInstall(agent.id)','未能启动安装程序'],
  ['hub.install(item.id)','技能安装失败'],
  ['hub.importFromFolder()','导入本地技能失败']
 ]){
  const folder=call==='hub.importFromFolder()'
  hook('await '+call+';',`const result = await ${call};
                {
                    ${folder?'if (result?.cancelled) return;':''}
                    if (!result?.ok) throw new Error(result?.message || "${fallback}");
                    ${folder?'props.onToast(result.message || "已导入本地技能");':''}
                }`)
 }
 // Importing a repo indexes its skills. Installation is a separate action.
 hook('await hub.importFromUrl(url);',`const result = await hub.importFromUrl(url);
                {
                    if (!Array.isArray(result?.items) || result.ok===false)
                        throw new Error(result?.message || "读取 GitHub 链接失败");
                    if (mounted.current) {
                        setHubItems(result.items);
                        setHubLoaded(true);
                        setCatalogSource({source:"import",query:""});
                        setQuery("");
                        setImportUrl("");
                    }
                    props.onRefresh();
                    props.onToast(result.items.length ? "已收录 "+result.items.length+" 项技能，可在详情中安装" : "未找到 SKILL.md");
                    return;
                }`)
 const ready='props.onToast(`已安装技能 ${String(item.name || item.id)}`);\n            });\n        };'
 hook(ready,ready+`\n        return jsx(Catalog,{
            ...props,sub,setSub,hubItems,hubLoaded,catalogSource,busy,query,setQuery,loadHub,
            importUrl,setImportUrl,importFromUrl,importFolder,installedCount,
            scanSkills,configureSkill,rescanAgents,configureAgent,installHubItem
        });
        `)
}
