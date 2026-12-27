"use strict";
// Run with Node. The optional argument selects another local build, e.g. src/minigame/core/app.bundle.js.
// Exercise the bundled Three, physics, event bus, gallery and boss without starting the browser or renderer.
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const file = process.argv[2] || path.join(__dirname, "../src/web/js/app.bundle.js");
const source = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
function section(from, to) {
  const a = source.indexOf(from), b = source.indexOf(to, a);
  assert(a >= 0 && b > a, "Bundle section missing: " + from + " ... " + to);
  return source.slice(a, b);
}
const { T, physics, Dy } = new Function("return " + section("", "var Wt=") +
  section("var u1=.42", "var $g=") + ";return {T:lt,physics:d3,Dy};})()")();
const V = T.Vector3;
const gallery = new Function("T", section("function meshTree(source)", "function loadModel(next)") + "return meshTree;")(T);
const level = new Function("Dy", section("const _ev=Dy(),_lvlUnsubs=[]", "let t={THREE:lt,params:i,events:_ev") +
  "return {events:_ev,capture(on){_captureLvlEvents=on},unload(t){" +
  section("while(_lvlUnsubs.length)", 'document.querySelectorAll(".bounty-hud') +
  section("const oldRoot=t.level?.root", "i.mode=wantBounty?") + "}};")(Dy);
const game = { THREE:T, events:level.events, params:{}, game:{state:"playing"}, scene:new T.Scene(), time:{t:0} };
game.physics = physics(game);
game.fx = {explosion:(pos,size) => game.events.emit("explosion",{pos,size})};
let roll = .2, kills = 0;
const timers = new Set(), hud = {querySelector(){return null}, getElementById(){return null}};
const create = new Function("document", "Math", "setTimeout", "clearTimeout", "lt",
  section("function createDistrictBoss(", "function buildCyberArena(") + "return createDistrictBoss;")(
  hud, Object.assign(Object.create(Math), {random:()=>roll}), f=>{timers.add(f);return f}, f=>timers.delete(f), T);
game.events.on("enemy:killed", () => kills++);
const near = (a,b) => assert(Math.abs(a-b) < 1e-5, a + " != " + b);

function encounter(bounty) {
  const root = new T.Group(), home = new V(bounty ? 0 : 112,0,0), front = bounty ? new V(0,0,-1) : new V(-1,0,0);
  const max = bounty ? 1850 : 1650, previousKills = kills;
  let loot = 0, taken = 0, credited;
  roll = .2;
  game.scene.add(root);
  game.level = {root};
  game.player = {pos:home.clone().addScaledVector(front,16), alive:true, onGround:true, damage(){taken++}};
  level.capture(true);
  const boss = create(game, {}, root, bounty ? {
    home, maxHp:max, homeYaw:Math.PI, bountyMode:true, bounds:{minX:-14,maxX:14,maxZ:11},
    getTarget:()=>game.player, onDefeated:()=>loot++, onDamage:(d,id)=>credited=id,
    getDamageMult:id=>id==="hunter" ? 1.35 : 1
  } : {});
  level.capture(false);
  const {group, state} = boss, boxes = game.physics.boxes, meshes = [];
  group.traverse(o=>{if(o.isMesh) meshes.push(o)});
  assert.equal(group.name, "district-boss-zhaowei");
  assert.equal(group.userData.model, "HY3D-SW07");
  assert.equal(state.hp, max);
  assert.equal(boxes.length, 18);
  const hidden = () => assert(boxes.every(b=>b.max.y<0), "Stale boss collider");
  hidden();
  assert.equal(meshes.filter(o=>o.isSkinnedMesh).length, 1);
  const skin = meshes.find(o=>o.isSkinnedMesh), {bones} = skin.skeleton;
  const {skinIndex, skinWeight, position} = skin.geometry.attributes;
  assert.equal(bones.length, 20);
  assert(bones.every(o=>o.name.startsWith("HY3D/")));
  assert.equal(skinWeight.count, position.count);
  assert.equal(skinIndex.count, position.count);
  for (let v=0; v<position.count; v++) {
    let sum = 0;
    for (let j=0; j<4; j++) {
      const idx = skinIndex.getComponent(v,j), w = skinWeight.getComponent(v,j);
      assert(Number.isInteger(idx) && idx>=0 && idx<bones.length && w>=0 && w<=1);
      sum += w;
    }
    near(sum, 1);
  }
  function tick(n=1) { for (let j=0;j<n;j++) { game.time.t+=1/60; boss.update(1/60); } }
  function until(action) { for (let j=0;j<300 && state.action!==action;j++) tick(); assert.equal(state.action,action); }
  function pose() {
    game.scene.updateMatrixWorld(true);
    skin.skeleton.update();
    assert(skin.skeleton.boneMatrices.every(Number.isFinite));
    const bounds = new T.Box3().setFromObject(skin, true), floor = bounds.min.y-group.position.y;
    assert(Math.abs(floor)<.15, state.action + " floor offset " + floor);
  }
  game.params.mechview=true; tick(); pose(); hidden(); assert(group.visible);
  game.params.mechview=false; boss.reset(); tick(); hidden(); assert(!group.visible);
  game.events.emit("campaign:boss");
  if (bounty) { assert.equal(state.action,"dormant"); boss.activate(); }
  assert.equal(state.action,"drop"); tick(60); hidden();
  assert(group.position.y>0 && group.position.y<40);
  until("intro"); pose(); until("idle"); pose();
  const box = tag=>boxes.find(b=>b.tag==="boss-"+tag), core = box("core"), head = box("head"), body = box("torso");
  const center = b=>b.min.clone().lerp(b.max,.5);
  const shoot = (b,damage,blade=false)=>game.events.emit("impact",{from:"player",point:center(b),hitBox:b,damage,blade});
  assert(core.max.y<0 && boss.ownsBladeBox(body));
  shoot({...body},40); assert.equal(state.hp,max);
  shoot(body,40,true); shoot(head,25); near(state.hp,max-40*.72-25*1.45);
  const hand = group.getObjectByName("HY3D/Hand.R"), rest = hand.getWorldPosition(new V());
  until("barrage"); tick(10); pose();
  const palm = hand.getWorldPosition(new V());
  assert(core.max.y>0 && palm.distanceTo(rest)>.3);
  const beam = root.children.find(o=>o.visible && o.geometry?.type==="CylinderGeometry");
  const muzzle = beam.localToWorld(new V(0,-.5,0));
  assert(muzzle.distanceTo(palm)<1.1, "Beam detached from hand");
  const eye = game.player.pos.clone().setY(1.68), aim = b=>center(b).sub(eye).normalize();
  for (const b of [core,head]) assert(game.physics.raycast(eye,aim(b),60)?.box===b,"Blocked "+b.tag);
  const lens = group.getObjectByName("HY3D/Core lens");
  const first = new T.Raycaster(eye,aim(core)).intersectObject(group,true)[0];
  assert(lens.visible && group.visible && first?.object===lens, "Core occluded by "+first?.object.name);
  const copy = gallery(group), replicas = [];
  copy.traverse(o=>{if(o.isMesh) replicas.push(o)});
  assert.equal(replicas.length, meshes.length);
  for (const o of meshes) {
    const replica = replicas.find(m=>m.geometry===o.geometry);
    assert(replica && !replica.isSkinnedMesh && replica.material===(o.userData.galleryMaterial||o.material));
  }
  assert(lens.userData.galleryMaterial && lens.material!==lens.userData.galleryMaterial, "Gallery must ignore combat flash");
  tick(41);
  const shot = root.children.find(o=>o.visible && o.name==="boss-projectile");
  assert(shot && shot.position.distanceTo(muzzle)<.5, "Shot detached from beam");
  tick(59); assert.equal(state.projectilesFired,3);
  const hp = state.hp; shoot(core,130); near(state.hp,hp-130*2.4);
  assert.equal(state.action,"stagger"); until("idle");
  for (const [action,distance,random] of [["slam",5,.2],["sweep",9,.1],["stomp",6,.96]]) {
    roll=random; game.player.pos.copy(boss.bossPos).addScaledVector(front,distance);
    until(action); const before=taken; tick(48); pose(); until("idle");
    if (action!=="stomp") assert(taken>before,action+" damage");
  }
  if (bounty) {
    const hp=state.hp; boss.applyDamage(10,home,"body","hunter");
    near(state.hp,hp-10*.72*1.35); assert.equal(credited,"hunter");
  }
  roll=.2; game.player.pos.copy(boss.bossPos).addScaledVector(front,16);
  until("barrage"); tick(60); assert(shot.visible);
  assert(boss.applyDamage(max*3,home,"body")); assert(!boss.applyDamage(max*3,home,"body"));
  assert.equal(kills,previousKills+1); assert.equal(loot,Number(bounty)); hidden();
  assert(root.children.every(o=>o.name!=="boss-projectile" || !o.visible));
  for (let j=0;j<4;j++) { tick(39); pose(); hidden(); }
  const count=root.children.length;
  for (let j=0;j<3;j++) {
    boss.reset(); hidden(); assert(!group.visible && !timers.size); assert.equal(state.hp,max);
    boss.activate(); until("idle"); assert.equal(boxes.length,18); assert.equal(root.children.length,count);
  }
  boss.reset();
  let textures=0, geometries=0;
  skin.skeleton.computeBoneTexture();
  skin.skeleton.boneTexture.addEventListener("dispose",()=>textures++);
  skin.geometry.addEventListener("dispose",()=>geometries++);
  level.unload(game);
  assert.equal(textures,1,"Bone texture disposal"); assert.equal(geometries,1,"Skin geometry disposal");
  game.events.emit("campaign:boss");
  assert(!root.parent && boxes.length===0 && state.action==="dormant");
  console.log("PASS",bounty?"bounty":"campaign",group.userData.model,meshes.length,"meshes,",bones.length,"bones");
}
encounter(false);
encounter(true);
