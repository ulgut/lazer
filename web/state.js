export const playerOffset=id=>5+id*9;
export function rankedPlayers(state) {
  return Array.from({length:state[4]},(_,id)=>{
    const p=playerOffset(id);
    return {id,team:state[p+5],kills:state[p+7],deaths:state[p+8]};
  }).sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths||a.id-b.id);
}
