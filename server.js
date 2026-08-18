const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, "database.json");
const PUBLIC = path.join(__dirname, "public");
const ADMIN_PHONE = "8858824277";
const COMMISSION_RATE = 0.10;

function loadDB(){
  if(!fs.existsSync(DB_FILE)) return {users:[],products:[],orders:[],sessions:{}};
  try{return JSON.parse(fs.readFileSync(DB_FILE,"utf8"));}catch{return {users:[],products:[],orders:[],sessions:{}};}
}
let db=loadDB();
if(!db.users.some(u=>u.email==="admin@architcosmetic.local")){
  db.users.push({id:"admin",name:"Archit Admin",phone:ADMIN_PHONE,email:"admin@architcosmetic.local",
    passwordHash:hashPassword("Admin@12345"),role:"admin",createdAt:new Date().toISOString()});
  saveDB();
}
function saveDB(){fs.writeFileSync(DB_FILE,JSON.stringify(db,null,2));}
function hashPassword(password){return crypto.scryptSync(password,"archit-cosmetic-salt",64).toString("hex");}
function verifyPassword(password,hash){return crypto.timingSafeEqual(Buffer.from(hashPassword(password),"hex"),Buffer.from(hash,"hex"));}
function id(){return crypto.randomUUID();}
function send(res,status,data,headers={}){
  res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Credentials":"true",...headers});
  res.end(JSON.stringify(data));
}
function cookie(name,value,maxAge=60*60*24*7){return `${name}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`;}
function body(req){return new Promise((resolve,reject)=>{let b="";req.on("data",c=>b+=c);req.on("end",()=>{try{resolve(b?JSON.parse(b):{})}catch(e){reject(e)}});});}
function userFrom(req){
  const raw=req.headers.cookie||"", m=raw.match(/ac_session=([^;]+)/);
  if(!m)return null;
  const uid=db.sessions[m[1]]; return uid?db.users.find(u=>u.id===uid)||null:null;
}
function safeUser(u){if(!u)return null;const {passwordHash,...x}=u;return x;}
function requireUser(req,res,roles){
  const u=userFrom(req);
  if(!u){send(res,401,{error:"Login required"});return null;}
  if(roles && !roles.includes(u.role)){send(res,403,{error:"Permission denied"});return null;}
  return u;
}
function publicProduct(p){return {...p};}

async function route(req,res){
  const u=new URL(req.url,`http://${req.headers.host}`);
  if(req.method==="OPTIONS"){res.writeHead(204,{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Credentials":"true","Access-Control-Allow-Headers":"Content-Type"});return res.end();}
  if(u.pathname==="/api/bootstrap" && req.method==="GET"){
    return send(res,200,{user:safeUser(userFrom(req)),products:db.products.filter(p=>p.status==="approved"||userFrom(req)?.role==="admin")});
  }
  if(u.pathname==="/api/auth/signup" && req.method==="POST"){
    const b=await body(req); const email=String(b.email||"").toLowerCase();
    if(!email||!b.password||!b.name)return send(res,400,{error:"Name, email and password required"});
    if(db.users.some(x=>x.email===email))return send(res,409,{error:"Email already registered"});
    const role=b.role==="seller"?"seller":"customer";
    const usr={id:id(),name:b.name,phone:b.phone||"",email,passwordHash:hashPassword(b.password),role,createdAt:new Date().toISOString()};
    db.users.push(usr);const sid=id();db.sessions[sid]=usr.id;saveDB();
    return send(res,201,{user:safeUser(usr)},{ "Set-Cookie":cookie("ac_session",sid)});
  }
  if(u.pathname==="/api/auth/login" && req.method==="POST"){
    const b=await body(req),email=String(b.email||"").toLowerCase(),usr=db.users.find(x=>x.email===email);
    if(!usr||!verifyPassword(b.password||"",usr.passwordHash))return send(res,401,{error:"Invalid email or password"});
    const sid=id();db.sessions[sid]=usr.id;saveDB();
    return send(res,200,{user:safeUser(usr)},{ "Set-Cookie":cookie("ac_session",sid)});
  }
  if(u.pathname==="/api/auth/logout" && req.method==="POST"){
    const raw=req.headers.cookie||"",m=raw.match(/ac_session=([^;]+)/);if(m)delete db.sessions[m[1]];saveDB();
    return send(res,200,{ok:true},{ "Set-Cookie":cookie("ac_session","",0)});
  }
  if(u.pathname==="/api/products" && req.method==="POST"){
    const usr=requireUser(req,res,["seller"]);if(!usr)return;
    const b=await body(req); if(!b.name||!b.price||!b.image)return send(res,400,{error:"Product name, price and image required"});
    const p={id:id(),name:b.name,brand:b.brand||"Other",cat:b.cat||"Cosmetics",price:Number(b.price),cost:Number(b.cost||0),
      stock:Number(b.stock||0),image:b.image,description:b.description||"",seller:usr.name,sellerId:usr.id,status:"pending",createdAt:new Date().toISOString()};
    db.products.push(p);saveDB();return send(res,201,{product:p});
  }
  if(u.pathname.startsWith("/api/products/") && req.method==="DELETE"){
    const usr=requireUser(req,res,["seller"]);if(!usr)return;
    const pid=u.pathname.split("/").pop(),p=db.products.find(x=>x.id===pid);
    if(!p||p.sellerId!==usr.id)return send(res,404,{error:"Product not found"});
    db.products=db.products.filter(x=>x.id!==pid);saveDB();return send(res,200,{ok:true});
  }
  if(u.pathname==="/api/orders" && req.method==="POST"){
    const usr=requireUser(req,res,["customer"]);if(!usr)return;
    const b=await body(req);if(!Array.isArray(b.items)||!b.items.length)return send(res,400,{error:"Cart is empty"});
    const items=[];
    for(const i of b.items){
      const p=db.products.find(x=>x.id===i.productId && x.status==="approved");
      if(!p)return send(res,400,{error:"A product is unavailable"});
      const qty=Math.max(1,Number(i.qty||1));if(p.stock<qty)return send(res,400,{error:`Not enough stock for ${p.name}`});
      items.push({productId:p.id,product:p.name,qty,price:p.price,seller:p.seller,sellerId:p.sellerId});
    }
    const total=items.reduce((a,i)=>a+i.price*i.qty,0);
    items.forEach(i=>{const p=db.products.find(x=>x.id===i.productId);p.stock-=i.qty;});
    const order={id:id(),customerId:usr.id,name:b.name||usr.name,phone:b.phone||usr.phone,address:b.address||"",city:b.city||"",pin:b.pin||"",
      payment:b.payment||"Cash on Delivery",paymentStatus:"Pending",total,status:"New",items,commission:Number((total*COMMISSION_RATE).toFixed(2)),
      sellerAmount:Number((total-total*COMMISSION_RATE).toFixed(2)),createdAt:new Date().toISOString()};
    db.orders.unshift(order);saveDB();return send(res,201,{order});
  }
  if(u.pathname==="/api/admin/orders" && req.method==="GET"){
    const usr=requireUser(req,res,["admin"]);if(!usr)return;return send(res,200,{orders:db.orders});
  }
  if(u.pathname==="/api/admin/products" && req.method==="GET"){
    const usr=requireUser(req,res,["admin"]);if(!usr)return;return send(res,200,{products:db.products});
  }
  if(u.pathname.startsWith("/api/admin/products/") && req.method==="PATCH"){
    const usr=requireUser(req,res,["admin"]);if(!usr)return;
    const pid=u.pathname.split("/").pop(),b=await body(req),p=db.products.find(x=>x.id===pid);
    if(!p)return send(res,404,{error:"Product not found"}); if(["approved","rejected","pending"].includes(b.status))p.status=b.status;saveDB();return send(res,200,{product:p});
  }
  if(u.pathname.startsWith("/api/admin/orders/") && req.method==="PATCH"){
    const usr=requireUser(req,res,["admin"]);if(!usr)return;
    const oid=u.pathname.split("/").pop(),b=await body(req),o=db.orders.find(x=>x.id===oid);
    if(!o)return send(res,404,{error:"Order not found"}); if(b.status)o.status=b.status;if(b.paymentStatus)o.paymentStatus=b.paymentStatus;saveDB();return send(res,200,{order:o});
  }

  let file=u.pathname==="/" ? path.join(PUBLIC,"index.html") : path.join(PUBLIC,u.pathname);
  if(!file.startsWith(PUBLIC))return send(res,403,{error:"Forbidden"});
  if(!fs.existsSync(file)||fs.statSync(file).isDirectory())return send(res,404,{error:"Not found"});
  const ext=path.extname(file),types={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".json":"application/json",".png":"image/png",".jpg":"image/jpeg",".svg":"image/svg+xml"};
  res.writeHead(200,{"Content-Type":types[ext]||"application/octet-stream"});fs.createReadStream(file).pipe(res);
}
const server=http.createServer((req,res)=>route(req,res).catch(e=>send(res,500,{error:"Server error",detail:e.message})));
server.listen(PORT,()=>console.log(`Archit Cosmetic Marketplace running on http://localhost:${PORT}`));
