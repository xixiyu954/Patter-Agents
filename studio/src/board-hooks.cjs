'use strict'
// Keep the host's operation lock, creation payload, source snapshots and IPC.
// The bridge view renders its own navigation inside the shared header.
module.exports=hook=>{
 hook('onSendToFleet: (goal, channelId) => handleJumpToFleet(goal, "split", channelId),',
  'onSendToFleet: (goal, channelId) => handleJumpToFleet(goal, "split", channelId), onSquad:(goal, rows)=>handleJumpToFleet(goal,"split",undefined,rows),')
 const page='function P6KanbanPage(props) {'
 hook(page,'const Board = PatterHome.createBoard(host.React, PatterHome.BridgeIcon(host.React));\n    '+page)
 const provided='const provided = props.taskSources?.[task.id] ??'
 hook(provided,'const provided = (props.taskSources instanceof Map ? props.taskSources.get(task.id) : props.taskSources?.[task.id]) ??')

 // Provide an explicit result so a rejected create keeps its draft and error in
 // the dialog.
 const operation=`setBusyTaskId(taskId);
            try {
                await operation();
            }
            catch (e) {
                props.onToast(errorText(e));
            }`
 hook(operation,`setBusyTaskId(taskId);
            try {
                await operation();
                return { ok: true };
            }
            catch (e) {
                props.onToast(errorText(e));
                return { ok: false, error: errorText(e) };
            }`)
 const create='await runOperation("__create__", async () => {'
 hook(create,'return '+create)
 for(const call of ['await bridge.tasks.update(', 'const result = await bridge.tasks.dispatch(', 'await bridge.tasks.delete(']){
  const start='await runOperation(id, async () => {\n                '+call
  hook(start,'return '+start)
 }
 // The local tasks service returns {task, conversation, run}. Older bridges
 // use the flat conversationId. Both still go through onOpenConversation.
 const open=`if (result?.conversationId) {
                    props.onOpenConversation(result.conversationId);
                }`
 hook(open,`const conversationId = result?.conversationId || ((result?.conversation?.id || result?.task?.conversationId));
                if (conversationId) props.onOpenConversation(conversationId);`)
 const render='const renderTaskCard = (task, columnId) => {'
 hook(render,`return jsx(Board, {
            tasks: props.tasks, taskSources: props.taskSources,
            sourceForTask: props.sourceForTask, resolveTaskSource: props.resolveTaskSource, sourceForModel: props.sourceForModel,
            resolveCardRoute, defaultRoute, effectiveModel, sourceNode, channelButton: props.channelButton,
            title, setTitle, desc, setDesc, effort, setEffort, budgetK, setBudgetK,
            effortLabel: p6EffortLabel, budgetLabel: p6BudgetLabel,
            busy, busyTaskId, connected: Boolean(bridge?.tasks),
            createTask, moveStatus, dispatchTask, deleteTask,
            onBack: props.onBackToLingshu, onRefresh: props.onRefresh,
            onOpenConversation: props.onOpenConversation, onSendToFleet: props.onSendToFleet,
            onSquad: props.onSquad, readSquad:()=>PatterHome.squad.snapshot(bridge),
            setSquadStatus:(id,status)=>bridge.tasks.update({id,status})
        });
        `+render)
}
