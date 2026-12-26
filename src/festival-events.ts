import * as THREE from 'three'
import { shown } from './height.ts'

const {sin,cos,PI}=Math
const white=0xfff7e6, ink=0x142651, gold=0xffcb17, red=0xe42b41, aqua=0x12cec4
const skin=[0xe1a77c,0x975738,0xffc89e,0xc37e54]
const kits=[red,aqua,gold,0x186fff,0xfe7947,white,0x9e4af5,0xec3e89]
const hash=(i:number)=>THREE.MathUtils.euclideanModulo(sin(i*87.31+2)*13715.9,1)

/** All dimensions in local metres. One draw per batch, even for the packed terraces. */
class Blocks {
  readonly mesh:THREE.InstancedMesh
  private o=new THREE.Object3D()
  private tint=new THREE.Color()
  private n=0
  constructor(group:THREE.Group,capacity:number,mat:THREE.Material=new THREE.MeshLambertMaterial()) {
    this.mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),mat,capacity)
    this.mesh.renderOrder=13
    this.mesh.frustumCulled=false
    group.add(this.mesh)
  }
  add(c:number,x:number,y:number,z:number,w:number,h:number,d:number,tilt=0,yaw=0) {
    this.o.position.set(x,y,z); this.o.scale.set(w,h,d)
    this.o.rotation.set(tilt,yaw,0,'YXZ'); this.o.updateMatrix()
    this.mesh.setColorAt(this.n,this.tint.setHex(c)); this.mesh.setMatrixAt(this.n++,this.o.matrix)
  }
  done() {
    this.mesh.count=this.n
    this.mesh.instanceMatrix.needsUpdate=true
    if(this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate=true
    this.n=0
  }
  /** Legs and arms swing in opposite phase. Feet meet the road on the downbeat. */
  athlete(i:number,x:number,y:number,z:number,shirt:number,phase:number,yaw:number,bib=false) {
    const size=bib?.92+.16*hash(i+33):1.22, step=sin(phase), up=.085*step*step, face=skin[i%4]
    const point=(color:number,u:number,v:number,w:number,sx:number,sy:number,sz:number,angle=0)=>
      this.add(color,x+size*(u*cos(yaw)+w*sin(yaw)),y+size*v+up,z+size*(w*cos(yaw)-u*sin(yaw)),sx*size,sy*size,sz*size,angle,yaw)
    point(shirt,0,1.19,.04,.47,.62,.29,.15)
    point(ink,0,.83,0,.43,.22,.31)
    point(face,0,1.68,.1,.3,.32,.3)
    point(i%5?0x34212a:shirt,0,1.84,.09,.32,.12,.33)
    if(bib) point(white,0,1.2,.198,.26,.19,.02,.15)
    for(const s of [-1,1]) {
      const a=s*step*.65-.24, knee=a+.48+.83*Math.max(0,s*cos(phase))
      const ky=.83-.4*cos(a), kz=-.4*sin(a), heel=ky-.39*cos(knee), foot=kz-.39*sin(knee)
      point(ink,s*.126,(.83+ky)/2,kz/2,.16,.42,.18,a)
      point(face,s*.126,(ky+heel)/2,(kz+foot)/2,.125,.41,.14,knee)
      point(white,s*.126,heel,foot+.08,.16,.12,.32,knee*.38)
      const arm=.2-a, elbow=arm-1.35, ey=1.43-.34*cos(arm), ez=.05-.34*sin(arm)
      point(shirt,s*.3,(1.43+ey)/2,(.05+ez)/2,.14,.36,.16,arm)
      point(face,s*.3,ey-.15*cos(elbow),ez-.15*sin(elbow),.12,.32,.13,elbow)
    }
  }
}

export class Match {
  readonly group=new THREE.Group()
  private team=new Blocks(this.group,360)
  private ball=new THREE.Mesh(new THREE.SphereGeometry(.23,10,8),new THREE.MeshBasicMaterial({color:white}))
  private clock={value:0}
  constructor() {
    this.group.position.set(-2681.5,0,2021.7); this.group.rotation.y=-15.9*PI/180
    // Match the two superellipses and stepped rake in scripts/models/landmarks.py.
    const mat=new THREE.MeshLambertMaterial()
    mat.onBeforeCompile=s=>{
      s.uniforms.fanTime=this.clock
      s.vertexShader='uniform float fanTime;\n'+s.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 seat=instanceMatrix[3].xyz;
        float wave=pow(max(0.,cos(atan(seat.z,seat.x)-fanTime*.84)),24.);
        transformed.y+=(.45*wave+.07*sin(fanTime*5.+seat.x))/length(instanceMatrix[1].xyz);
      `)
    }
    const fans=new Blocks(this.group,20000,mat), lights=new Blocks(this.group,140,new THREE.MeshBasicMaterial())
    for(let row=0;row<16;row++) {
      const t=(row+.5)*.84/16
      if(row===8) continue
      for(let j=0;j<480;j++) {
        if(j%60<3 || hash(j+row*480)<.08) continue
        const a=2*PI*(j+hash(row)*.6)/480, u=cos(a),v=sin(a)
        const ring=(e:number)=>(Math.abs(u)**e+Math.abs(v)**e)**(-1/e)
        const x=u*(39.5*ring(9)*(1-t)+95*ring(2.9)*t), z=v*(57.5*ring(9)*(1-t)+73*ring(2.9)*t)
        const y=shown(1.6+14.4*t**1.12), id=row*480+j, yaw=Math.atan2(x,z)
        const kit=z>0?gold:red, c=hash(id+20)<.18?(z>0?ink:white):kit
        fans.add(c,x,y+.46,z,.72,.93,.55,0,yaw)
        fans.add(skin[id%4],x,y+1.1,z,.39,.4,.39)
        if(id%13===0) fans.add(c,x,y+1.52,z,1.21,.19,.13,0,yaw)
        if(row===6 && j%20===4) {
          fans.add(ink,x,y+2,z,.075,3.9,.075)
          fans.add(kit,x+1.2,y+3.35,z,2.4,1.35,.09)
          fans.add(z>0?ink:white,x+1.2,y+3.37,z,2.41,.31,.11)
        }
      }
    }
    for(const s of [-1,1]) for(let j=-5;j<=5;j++) {
      const z=10*j, y=shown(20.5+9*(1-(z/65)**2)**.55)
      for(let k=-2;k<=2;k++) lights.add(0xfff5cd,48*s,y-.55,z+k*.92,.54,.78,.76)
    }
    const pitch=new Blocks(this.group,24,new THREE.MeshBasicMaterial({transparent:true,opacity:.34,depthWrite:false}))
    for(let i=0;i<12;i++)pitch.add(i%2?0x76df72:0x55bf64,0,.29,(i-5.5)*8.75,68,.02,8.75)
    pitch.done(); fans.done(); lights.done()
    this.ball.renderOrder=13; this.group.add(this.ball)
    this.group.updateMatrixWorld(true)
  }
  update(time:number) {
    this.clock.value=time%10000
    const bx=17*sin(.48*time), bz=30*sin(.23*time)
    for(const s of [-1,1]) for(let i=0;i<11;i++) {
      const row=i<1?0:i<=4?1:i<=8?2:3
      const x=row===0?bx*.18:row===3?(i===9?bx+s*1.6:12*s):((i-1)%4-1.5)*13+bx*.3+2*sin(time+i)
      const z=row===0?s*49:row===3&&i===9?bz+s*1.7:s*(44-15*row)+bz*.4+3*cos(i+time*.8)
      this.team.athlete(i,x,.33,z,row===0?aqua:s>0?gold:red,time*7+i,Math.atan2(bx-x,bz-z))
    }
    this.team.done()
    this.ball.position.set(bx,.55+1.3*Math.abs(sin(time*2.5)),bz); this.ball.updateMatrixWorld()
  }
}

export class Marathon {
  readonly group=new THREE.Group()
  private runners=new Blocks(this.group,3200)
  constructor() {
    this.group.position.set(-2256,0,-725); this.group.rotation.y=PI/2-1.847
    const props=new Blocks(this.group,2500)
    for(const s of [-1,1]) {
      props.add(ink,4*s,2.75,0,.72,5.5,.85)
      props.add(aqua,4*s,1.35,0,.78,2.7,.92)
      props.add(white,4*s,2.9,0,.79,.22,.93)
      for(let j=-17;j<=17;j++) {
        const z=j*4, x=s*3.55+this.bend(z)
        props.add(j%2?ink:aqua,x,.6,z,.1,.85,3.94)
        props.add(white,x,1.04,z,.14,.1,4)
        props.add(white,x,.53,z-1.92,.13,1.06,.13)
        if(j%4===0) {
          props.add(ink,x,2,z,.07,4,.07)
          props.add(j%8?gold:red,x,3.34,z+.49,.08,1.23,1)
        }
        for(let k=0;k<5;k++) {
          const id=(j+17)*5+k, u=x+s*(.54+hash(id)*1.15), v=z-1.6+k*.78
          props.add(kits[id%8],u,1.04,v,.39,.8,.45)
          props.add(ink,u,.36,v,.32,.72,.36)
          props.add(skin[id%4],u,1.61,v,.31,.34,.31)
          if(id%4===0) props.add(gold,u,1.98,v,.12,.23,1)
        }
      }
    }
    props.add(ink,0,5.44,0,8.9,1.38,1)
    for(let j=0;j<24;j++) for(let k=0;k<2;k++) {
      props.add((j+k)%2?white:ink,(j-11.5)*.355,5.44+(k-.5)*.355,0,.355,.355,1.03)
      props.add((j+k)%2?white:ink,(j-11.5)*.29,.06,(k-.5)*.29,.29,.04,.29)
    }
    props.done(); this.group.updateMatrixWorld(true)
  }
  // Lateral offset sampled from the two curbs of Herbert Samuel in ground.bin.
  private bend(z:number){return Math.abs(z)*.025-.08}
  update(time:number) {
    for(let i=0;i<200;i++) {
      const lane=i%5, speed=3.2+lane*.28
      const z=(time*speed+Math.floor(i/5)*3.5+hash(i)*1.6)%140-70
      const x=this.bend(z)+(lane-2)*1.14+.26*sin(i+time*.68)
      this.runners.athlete(i,x,.06,z,kits[Math.floor(hash(i+10)*8)],time*(8+speed*.4)+i,0,true)
    }
    this.runners.done()
  }
}

/** Firework shells and their fading sparks share a ballistic trajectory with a delayed trail. */
export class Holiday {
  readonly group=new THREE.Group()
  private clock={value:0}
  private sparks:THREE.Points
  constructor() {
    const pos:number[]=[], colors:number[]=[], phases:number[]=[]
    for(let i=0;i<180;i++) for(let shell=0;shell<9;shell++) {
      const index=i*71%180
      const h=1-2*(index+.5)/180, angle=index*2.39996, r=Math.sqrt(1-h*h)
      const c=new THREE.Color([0xffbe51,0x64eaff,0xff628e,0xfff1bc,0x6f91ff][shell%5])
      const speed=18+hash(i+shell)*14
      for(let k=0;k<9;k++) {
        pos.push(r*cos(angle)*speed,h*speed,r*sin(angle)*speed)
        colors.push(c.r,c.g,c.b)
        phases.push(shell,k/9,i===0?0:hash(i))
      }
    }
    const geom=new THREE.BufferGeometry()
    for(const [name,values] of Object.entries({position:pos,color:colors,phase:phases})) geom.setAttribute(name,new THREE.Float32BufferAttribute(values,3))
    const mat=new THREE.ShaderMaterial({
      uniforms:{clock:this.clock},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`uniform float clock; attribute vec3 phase,color; varying vec3 tint;
      void main(){
        float id=phase.x, tail=phase.y, t=mod(clock+id*.85,7.65)-1.6-tail*.56;
        vec3 origin=vec3(55.*sin(id*19.),86.+24.*sin(id*5.),119.*cos(id*7.));
        float age=max(0.,t);
        vec3 p=origin+position*(1.-exp(-age*.47))/.47;
        p.y-=4.9*age*age;
        float alpha=(1.-tail)*(1.-smoothstep(1.1,2.4+phase.z,age));
        if(t<0.) {
          p.y=origin.y*(1.-t*t/2.56);
          alpha*=step(0.,p.y)*step(phase.z,.014);
        }
        tint=mix(color,vec3(1.),.48*(1.-tail))*alpha*(1.5+.45*sin(t*15.+phase.z*50.));
        vec4 v=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(3100./max(1.,-v.z),1.7,14.)*(1.-tail*.52);
      }`,
      fragmentShader:`varying vec3 tint; void main(){
        float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(tint,1.-smoothstep(.08,.5,d));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    })
    this.sparks=new THREE.Points(geom,mat); this.sparks.frustumCulled=false; this.sparks.renderOrder=14
    this.group.position.set(-2720,0,-725); this.group.add(this.sparks)
    const barges=new Blocks(this.group,54)
    for(let id=0;id<9;id++) {
      const x=55*sin(id*19),z=119*cos(id*7)
      barges.add(ink,x,.65,z,5,1.5,13)
      barges.add(white,x,1.56,z,4.7,.3,12.8)
      barges.add(0x667789,x,2,z,3,.8,4)
    }
    barges.done(); this.group.updateMatrixWorld(true)
  }
  update(time:number,low:boolean) {
    this.clock.value=time%7.65
    this.sparks.geometry.setDrawRange(0,(low?96:180)*9*9)
  }
}
