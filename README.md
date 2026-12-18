# iTalkPOC Custom Web App (POC Dispatch System)

Web App ศูนย์สั่งการวิทยุสื่อสาร Push-to-Talk (PTT) แบบ Responsive สำหรับทั้งคอมพิวเตอร์และมือถือ เชื่อมต่อกับระบบ **iTalkPOC** (`italkpoc.com`) ผ่าน Node.js HTTP/WebSocket Proxy

## โครงสร้างโปรเจกต์
- `server/index.js` — Express HTTP Proxy (`/api/*` -> `https://www.italkpoc.com/radio/Api/*`) และ WebSocket Binary Relay (`/wss` -> `wss://www.italkpoc.com/wss/`) พร้อมเสิร์ฟไฟล์ Frontend (`client/dist`)
- `client/` — React + Vite + Tailwind CSS + WebAssembly EVRC Codec (`public/static/codeco/`)

## การรันทดสอบบนเครื่อง (Development)
```bash
npm install
npm --prefix client install
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend Proxy: `http://localhost:3001`

## การ Deploy ขึ้น Cloud / VPS (Railway, Render, Docker)
1. ตั้งค่า Build Command: `npm install && npm run build`
2. ตั้งค่า Start Command: `npm start`
3. หรือใช้ `Dockerfile` ที่เตรียมไว้ให้ได้เลย (พอร์ตเริ่มต้น `3001` หรืออิงจาก `process.env.PORT`)
