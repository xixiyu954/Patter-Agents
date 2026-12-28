'use strict'
// Keep the original modal's submit, validation, busy state, IPC and completion.
// Bridge drafts (especially passwords) are discarded on close or target change.
module.exports=hook=>{
 const factory='function createP6QuotaViews(host) {'
 hook(factory,factory+'\n    const Treasury=PatterHome.createTreasury(host.React,PatterHome.BridgeIcon(host.React));')
 const modal='function P6QuickAddModal(props) {'
 hook(modal,modal+`

        if (!props.mode) return null;
        const firstSite = props.mode!=="site" && !props.sites.length;
        return jsx(P6QuickAddFields,firstSite ? {...props,mode:"site",firstSite} : props,
            (firstSite?"first":props.mode)+":"+(props.initialSiteId||""));
    }
    function P6QuickAddFields(props) {`)
 // Never book example amounts as an actual first purchase in the new layout.
 const initial=`const [baseUrl, setBaseUrl] = React.useState("https://");
        const [panelKind, setPanelKind] = React.useState("sub2api");
        const [paidCny, setPaidCny] = React.useState("2");
        const [receivedUsd, setReceivedUsd] = React.useState("30");`
 hook(initial,initial.replace('("https://")','("")')
   .replace('("2")','("")').replace('("30")','("")'))
 const paid='paidCny: Number(paidCny) >= 0 ? Number(paidCny) : undefined,'
 hook(paid,paid.replace('Number(paidCny) >=', 'paidCny.trim() && Number(paidCny) >='))
 // A provider/IPC error may contain the submitted secret. Keep it out of the UI.
 const modalError=`setErr(e instanceof Error ? e.message : String(e));
            }
            finally {
                setBusy(false);
            }
        };
        const title = props.mode === "site"`
 hook(modalError,modalError.replace('e instanceof Error ? e.message : String(e)', '"保存失败，请检查输入内容与本机服务后重试。"'))
 const title='const title = props.mode === "site"'
 hook(title,`return jsx(Treasury.QuickAdd,{
            ...props,submit,available:!!bridge,err,setErr,busy,
            siteName,setSiteName,baseUrl,setBaseUrl,panelKind,setPanelKind,paidCny,setPaidCny,receivedUsd,setReceivedUsd,
            targetSiteId,setTargetSiteId,targetGroupId,setTargetGroupId,keyLabel,setKeyLabel,apiKey,setApiKey,calUsd,setCalUsd
        });
        `+title)
 const page='return jsxs("div", {\n            className: "p6-page pt-quota-page",'
 hook(page,`return jsx(Treasury.Page,{
            ...props,usd:p6FmtUsd,cny:p6FmtCny,health:p6HealthWord
        });
        `+page)
}
