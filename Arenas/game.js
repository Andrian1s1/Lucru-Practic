const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

let keys = {};
let lastTime = 0;
let fps = 0, frames = 0, fpsTimer = 0;
let spawnInterval = null;
let shootInterval = null;
let animating = false;
// audio + particles + camera
let audioCtx = null;
let particles = [];
// cameraShake removed per request (no screen tremble)
let cameraShake = 0;

class Player{
    constructor(){
        this.width=50;
        this.height=30;
        this.x=canvas.width/2-this.width/2;
        this.y=canvas.height-80;
        this.speed=6;
        this.hp=100;
        this.recoil = 0; // recoil offset in px
    }

    draw(){
        // player body
        ctx.fillStyle = "cyan";
        ctx.fillRect(this.x, this.y, this.width, this.height);

        // stylized AK-like weapon (side silhouette)
        // apply recoil offset (weapon moves back when firing)
        const px = this.x + 6 - this.recoil; // left start (stock)
        const py = this.y + 6;

        // stock
        ctx.fillStyle = '#5d3a1a';
        ctx.fillRect(px - 8, py + 6, 18, 8);

        // receiver
        ctx.fillStyle = '#3b2b20';
        ctx.fillRect(px + 8, py + 2, 36, 10);

        // magazine (curved block)
        ctx.fillStyle = '#2f2f2f';
        ctx.beginPath();
        ctx.moveTo(px + 22, py + 12);
        ctx.quadraticCurveTo(px + 28, py + 26, px + 34, py + 12);
        ctx.closePath();
        ctx.fill();

        // barrel (shifted slightly by recoil)
        ctx.fillStyle = '#222';
        ctx.fillRect(px + 42, py - 18, 6 + Math.min(6, this.recoil*0.5), 30);

        // front sight
        ctx.fillStyle = '#111';
        ctx.fillRect(px + 46, py - 20, 2, 6);

        // pistol grip
        ctx.fillStyle = '#3b2b20';
        ctx.fillRect(px + 12, py + 12, 6, 10);

        // small metallic accents
        ctx.fillStyle = '#88ffff';
        ctx.fillRect(px + 40, py - 6, 6, 2);
    }

    update(){
        if(keys["ArrowLeft"]) this.x-=this.speed;
        if(keys["ArrowRight"]) this.x+=this.speed;
    }
}

class Enemy{
    constructor(speed){
        this.size=30;
        this.x=Math.random()*(canvas.width-this.size);
        this.y=-this.size;
        this.speed=speed;
    }

    draw(){
        ctx.fillStyle="red";
        ctx.fillRect(this.x,this.y,this.size,this.size);
    }

    update(){
        this.y+=this.speed;
    }
}

class Projectile{
    constructor(x,y){
        this.x=x;
        this.y=y;
        this.speed=18; // much faster projectile
        this.size=6;
        this.width = 4;
        this.height = 20;
        this.alpha = 1.0;
    }

    draw(){
        // tracer line
        ctx.save();
        ctx.globalAlpha = Math.max(0.15, this.alpha);
        ctx.strokeStyle = 'rgba(255,230,140,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(this.x, this.y + 12);
        ctx.stroke();
        // bullet body
        ctx.fillStyle="#ffd54f";
        ctx.fillRect(this.x - this.width/2, this.y - this.height, this.width, this.height);
        ctx.restore();
    }

    update(){
        this.y -= this.speed;
        this.alpha -= 0.01;
    }
}

class GameManager{
    constructor(){
        this.player=new Player();
        this.enemies=[];
        this.projectiles=[];
        this.score=0;
        this.level=1;
        this.spawnRate=2000;
        this.shootRate=80; // faster automatic fire rate (ms)
        this.paused=false;
    }

    restart(){
        // reset core state without reloading the page
        this.player = new Player();
        this.enemies.length = 0;
        this.projectiles.length = 0;
        this.score = 0;
        this.level = 1;
        this.spawnRate = 2000;
        this.paused = false;
        this.muzzles = [];
        document.getElementById("score").textContent = this.score;
        document.getElementById("level").textContent = this.level;
        document.getElementById("hpBar").style.width = this.player.hp + "%";
    }

    spawnEnemy(){
        this.enemies.push(new Enemy(2+this.level*0.5));
    }

    shoot(){
        // spawn from weapon barrel coordinates
        // approximate barrel tip for AK silhouette (near front of player's weapon)
        const barrelX = this.player.x + 6 + 46; // matches drawing offsets
        const barrelY = this.player.y + 6 - 18; // top of barrel
        this.projectiles.push(new Projectile(barrelX, barrelY));
        // add muzzle flash (short, bright)
        if(!this.muzzles) this.muzzles = [];
        this.muzzles.push({ x: barrelX, y: barrelY, t: 40, r: 12 });

        // smoke particle at muzzle
        this.spawnParticle(barrelX, barrelY - 6, 'smoke');

        // play gunshot sound (synth) if audio allowed
        playGunshot();

        // eject shell casing (from right side ejection port of AK silhouette)
        if(!this.cases) this.cases = [];
        // position the casing near the ejection port on the right side of the receiver
        const eax = this.player.x + this.player.width/2 + 18; // right of receiver
        const eay = this.player.y + 4; // slightly above center
        // eject with a burst to the right and slightly upwards, add rotational velocity
        const vx = 2.2 + Math.random()*1.6; // horizontal speed increased
        const vy = -0.9 - Math.random()*0.8; // upward speed increased
        const vr = 0.6 + Math.random()*1.2; // angular speed increased
        this.cases.push({ x: eax, y: eay, vx: vx, vy: vy, vr: vr, life: 1200, rot: Math.random()*Math.PI });
        
        // apply recoil to player (visual only)
        this.player.recoil = Math.min(8, (this.player.recoil || 0) + 5);
    }

    collision(a,b){
        return a.x < b.x+b.size &&
               a.x+a.size > b.x &&
               a.y < b.y+b.size &&
               a.y+a.size > b.y;
    }

    update(){
        if(this.paused) return;

        this.player.update();
        this.projectiles.forEach(p=>p.update());
        this.enemies.forEach(e=>e.update());

        // update muzzles
        if(this.muzzles){
            for(let i=this.muzzles.length-1;i>=0;i--){
                this.muzzles[i].t -= 16;
                if(this.muzzles[i].t <= 0) this.muzzles.splice(i,1);
            }
        }

        // update particles (smoke, impact)
        for(let i=particles.length-1;i>=0;i--){
            const p = particles[i];
            p.vy += (p.type==='smoke'? 0.0002 : 0.004) * 16;
            p.vx *= 0.995;
            p.x += p.vx * 16 * 0.06;
            p.y += p.vy * 16 * 0.06;
            p.life -= 16;
            p.alpha = Math.max(0, p.life / p.maxLife);
            if(p.life <= 0) particles.splice(i,1);
        }

        // update shell casings
        if(this.cases){
            for(let i=this.cases.length-1;i>=0;i--){
                const c = this.cases[i];
                // physics: gravity + air drag
                c.vy += 0.004 * 16;
                c.vx *= 0.995;
                c.x += c.vx * 16 * 0.06;
                c.y += c.vy * 16 * 0.06;
                c.rot += (c.vr || 0.6) * 0.06;
                c.life -= 16;
                if(c.life <= 0 || c.y > canvas.height + 80) this.cases.splice(i,1);
            }
        }

        this.enemies.forEach((enemy,ei)=>{
            if(enemy.y>canvas.height){
                this.enemies.splice(ei,1);
                this.player.hp-=10;
                document.body.classList.add("hit");
                setTimeout(()=>document.body.classList.remove("hit"),200);
            }

            this.projectiles.forEach((proj,pi)=>{
                if(this.collision(
                    {x: proj.x - (proj.width/2), y: proj.y - proj.height, size: proj.width},
                    enemy)){
                    this.score+=10;
                    // spawn impact particles
                    this.spawnImpact(enemy.x + enemy.size/2, enemy.y + enemy.size/2);
                    this.enemies.splice(ei,1);
                    this.projectiles.splice(pi,1);
                    // impact sound disabled per user request
                }
            });
        });

        if(this.score>this.level*200){
            this.level++;
            this.spawnRate*=0.9;
        }

        document.getElementById("score").textContent=this.score;
        document.getElementById("level").textContent=this.level;
        document.getElementById("hpBar").style.width=this.player.hp+"%";

        if(this.player.hp<=0){
            // show game over alert, save score and restart game after OK
            alert("Game Over");
            try{ localStorage.setItem("highscore", this.score); }catch(e){}
            // stop intervals, reset game state and restart intervals
            stopIntervals();
            this.restart();
            startIntervals();
            // ensure animation loop runs
            if(!animating){ animating = true; requestAnimationFrame(animate); }
        }

        // decay recoil on player
        if(this.player.recoil && this.player.recoil > 0){
            this.player.recoil = Math.max(0, this.player.recoil - 0.9);
        }
    }

    draw(){
        // drawing without camera shake (no trembling)
        ctx.clearRect(0,0,canvas.width,canvas.height);
        this.player.draw();
        // draw muzzle flashes behind projectiles for visibility
        if(this.muzzles){
            this.muzzles.forEach(m=>{
                ctx.fillStyle = 'rgba(255,220,120,0.95)';
                ctx.beginPath(); ctx.arc(m.x, m.y-6, 8, 0, Math.PI*2); ctx.fill();
            });
        }
        this.projectiles.forEach(p=>p.draw());
        this.enemies.forEach(e=>e.draw());

        // draw particles
        particles.forEach(pp=>{
            ctx.save();
            ctx.globalAlpha = pp.alpha;
            if(pp.type==='smoke'){
                ctx.fillStyle = 'rgba(120,120,130,0.65)';
                ctx.beginPath(); ctx.arc(pp.x, pp.y, pp.size * (1 - pp.alpha*0.2), 0, Math.PI*2); ctx.fill();
            } else if(pp.type==='impact'){
                ctx.fillStyle = 'rgba(255,180,80,0.95)';
                ctx.beginPath(); ctx.arc(pp.x, pp.y, pp.size * (1 - pp.alpha*0.1), 0, Math.PI*2); ctx.fill();
            }
            ctx.restore();
        });

        // no camera shake to decay
    }
}

const game=new GameManager();

function animate(timestamp){
    let delta=timestamp-lastTime;
    lastTime=timestamp;

    frames++;
    if(timestamp-fpsTimer>1000){
        fps=frames;
        frames=0;
        fpsTimer=timestamp;
        document.getElementById("fps").textContent=fps;
    }

    game.update();
    game.draw();
    requestAnimationFrame(animate);
}

function startIntervals(){
    if(spawnInterval) clearInterval(spawnInterval);
    if(shootInterval) clearInterval(shootInterval);
    spawnInterval = setInterval(()=>game.spawnEnemy(), game.spawnRate);
    shootInterval = setInterval(()=>game.shoot(), game.shootRate);
}

function stopIntervals(){
    if(spawnInterval) { clearInterval(spawnInterval); spawnInterval = null; }
    if(shootInterval) { clearInterval(shootInterval); shootInterval = null; }
}

window.addEventListener("keydown", e => {
    keys[e.key] = true;
    if (e.key === "p") {
        // toggle pause
        const pauseBtn = document.getElementById('pauseBtn');
        game.paused = !game.paused;
        if (game.paused) stopIntervals(); else startIntervals();
        if (pauseBtn) pauseBtn.textContent = game.paused ? 'Continuă' : 'Pauză';
    }
});
window.addEventListener("keyup", e => keys[e.key] = false);

const startBtn = document.getElementById("startBtn");
const pauseBtn = document.getElementById("pauseBtn");
const modeBtn = document.getElementById("modeBtn");

startBtn.onclick = () => {
    if (animating) return;
    animating = true;
    game.paused = false;
    startIntervals();
    requestAnimationFrame(animate);
    startBtn.disabled = true;
    if (pauseBtn) pauseBtn.textContent = 'Pauză';
};

pauseBtn.onclick = () => {
    game.paused = !game.paused;
    if (game.paused) {
        stopIntervals();
        pauseBtn.textContent = 'Continuă';
    } else {
        startIntervals();
        pauseBtn.textContent = 'Pauză';
    }
};

modeBtn.onclick = () => document.body.classList.toggle("neon");

// ensure game initially not running until Start pressed
animating = false;

// --- Audio synthesis helpers ---
function ensureAudio(){
    // audio disabled by user request
    audioCtx = null;
}

function playGunshot(){
    if(!audioCtx) try{ ensureAudio(); }catch(e){}
    if(!audioCtx) return;
    const len = 0.07 * audioCtx.sampleRate;
    const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    // white noise burst shaped
    for(let i=0;i<len;i++){
        const t = i/len;
        const env = Math.pow(1 - t, 3);
        data[i] = (Math.random()*2 - 1) * env * (0.9 - 0.6 * t);
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    const band = audioCtx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 2000; band.Q.value = 0.7;
    const gain = audioCtx.createGain(); gain.gain.value = 1.6;
    src.connect(band); band.connect(gain); gain.connect(audioCtx.destination);
    src.start();
}

function playCasingSound(){
    // disabled by user request
    return;
}

function playImpactSound(){
    // disabled by user request
    return;
}

// particle spawners
GameManager.prototype.spawnParticle = function(x,y, type='smoke'){
    const p = { x:x, y:y, vx:(Math.random()-0.5)*0.6, vy: (type==='smoke'? -0.2 - Math.random()*0.3 : -0.5 - Math.random()*0.5), life: 400 + Math.random()*300, maxLife: 400 + Math.random()*300, type:type, size: 6 + Math.random()*6, alpha:1 };
    particles.push(p);
};

GameManager.prototype.spawnImpact = function(x,y){
    for(let i=0;i<10;i++) particles.push({ x:x + (Math.random()-0.5)*12, y:y + (Math.random()-0.5)*12, vx:(Math.random()-0.5)*1.6, vy:(Math.random()-0.5)*1.6, life: 220 + Math.random()*160, maxLife:220 + Math.random()*160, type:'impact', size: 3 + Math.random()*5, alpha:1 });
};

// audio initialization removed (audio disabled by user request)