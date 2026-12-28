'use strict'
module.exports=hook=>{
 // Native slot cleanup, IPC allowlists and request lifetimes stay with the host.
 // Only mount entries needed for the current category.
 hook('function mountSlot(slot, host, ctx) {','function mountSlot(slot, host, ctx, include) {')
 const entries='const entries = Array.from(p621SlotEntries.get(slot)?.values() || [])'
 hook(entries,entries+'.filter(entry => !include || include(entry.id))')
 const context='p621SlotContext(props.route, { taskId: props.taskId, title: props.title })'
 hook(context+');',context+', props.include);')
 hook('[props.slot, props.route, props.taskId, props.title]);','[props.slot, props.route, props.taskId, props.title, props.include]);')
 const create='function createP6SecondaryViews(host) {'
 hook(create,create+'\n    const Preferences=PatterHome.createPreferences(host.React, PatterHome.BridgeIcon(host.React));')
 const controls='const stopped = Boolean(wsStatus?.emergencyStopped);'
 hook(controls,controls+`
        return jsx(Preferences,{
            ...props,Slot:P621Slot,bridge,wsStatus,workflows,updateState,netSettings,
            busy,busyAction,stopping,stopped,loadOps,runAction,openDataFolder,
            emergencyStop,resetEmergencyStop,triggerWorkflow
        });`)
}
