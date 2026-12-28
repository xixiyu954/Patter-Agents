'use strict'
// Use the stage content box (not its padding) and account for the handles
// and picker in parallel.css. Keep the user's proportions on a wider window.
function paneLayout(requested,count,width,adding){
 const picker=adding?12+Math.max(312,Math.min(420,width*.32)):0
 const unit=Math.max(1,(width-picker-12*(count-1))/count)
 const floor=Math.min(1,Math.max(.6,320/unit))
 const smallest=Math.min(...requested.slice(0,count))
 const scale=smallest<floor?(1-floor)/(1-smallest):1
 const ratios=requested.map(r=>1+(r-1)*scale)
 function bounds(index){
  const pair=ratios[index]+ratios[index+1]
  const percent=r=>Math.round(r/pair*100)
  return {min:percent(floor),max:percent(pair-floor),now:percent(ratios[index]),
   low:(floor-ratios[index])*unit,high:(ratios[index+1]-floor)*unit}
 }
 function resize(index,dx){
  const next=ratios.slice(),{low,high}=bounds(index)
  const step=Math.max(low,Math.min(high,dx))/unit
  next[index]+=step
  next[index+1]-=step
  return next
 }
 return {ratios,unit,bounds,resize}
}
module.exports={paneLayout}
