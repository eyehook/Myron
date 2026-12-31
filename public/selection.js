// Replace arrays on change so history can retain an ordered selection.
export function select(current,target,toggle){
  if(!toggle) return target?[target]:[]
  if(!target) return current
  return current.includes(target)?current.filter(m=>m!==target):[...current,target]
}
