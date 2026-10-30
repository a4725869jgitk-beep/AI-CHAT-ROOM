import React from 'react';
import qrcode from 'qrcode-generator';

// Draws the QR code as plain SVG rectangles (no HTML injection). Scanning opens the phone address with the
// one-time pairing code in the URL fragment; the page removes it from the address bar before using it.
export function PhoneQR({text,size=220}:{text:string;size?:number}){
 const qr=qrcode(0,'M');qr.addData(text);qr.make();
 const n=qr.getModuleCount(),margin=4,total=n+margin*2,cells:React.ReactElement[]=[];
 for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))cells.push(<rect key={r*n+c} x={c+margin} y={r+margin} width={1} height={1}/>);
 return <svg className="phone-qr" role="img" aria-label="手機配對 QR code" width={size} height={size} viewBox={`0 0 ${total} ${total}`} shapeRendering="crispEdges"><rect width={total} height={total} fill="#fff"/><g fill="#000">{cells}</g></svg>;
}
