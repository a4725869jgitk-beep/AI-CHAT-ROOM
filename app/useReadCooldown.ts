import {useEffect,useState} from 'react';
import {cooldownSeconds,onReadCooldown} from './read-network';
export function useReadCooldown(){const [seconds,setSeconds]=useState(cooldownSeconds);useEffect(()=>{const update=()=>setSeconds(cooldownSeconds()),remove=onReadCooldown(update),timer=setInterval(update,1000);return()=>{remove();clearInterval(timer)}},[]);return seconds}
