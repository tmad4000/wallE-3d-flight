
import React, { Suspense, useState, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Stars, PerspectiveCamera, Environment } from '@react-three/drei';
import * as THREE from 'three';
import { Physics, useSphere, useBox } from '@react-three/cannon';

// --- Types ---

type SceneMode = 'VOID' | 'CYBER';

// --- Components ---

const Particles = ({ active, position, quaternion }: { active: boolean, position: THREE.Vector3, quaternion: THREE.Quaternion }) => {
  const mesh = useRef<THREE.Points>(null!);
  const count = 1200;
  
  const [particles] = useState(() => {
    const p = new Float32Array(count * 3);
    const v = new Float32Array(count * 3);
    const l = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      l[i] = 0;
      p[i * 3] = p[i * 3 + 1] = p[i * 3 + 2] = 9999;
    }
    return { positions: p, velocities: v, lifetimes: l };
  });

  useFrame((state, delta) => {
    if (!mesh.current) return;
    
    const posAttr = mesh.current.geometry.attributes.position;
    const pArray = posAttr.array as Float32Array;
    
    if (active) {
      const emitRate = 12; // More dense trail
      for (let j = 0; j < emitRate; j++) {
        const index = particles.lifetimes.indexOf(0); 
        const targetIndex = index === -1 ? Math.floor(Math.random() * count) : index;

        particles.lifetimes[targetIndex] = 1.0; 
        
        pArray[targetIndex * 3] = position.x;
        pArray[targetIndex * 3 + 1] = position.y;
        pArray[targetIndex * 3 + 2] = position.z;
        
        // Particles fire BACKWARD relative to the player (+Z)
        const sprayDir = new THREE.Vector3(
          (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 0.4,
          2.5 // Shooting towards the camera
        ).applyQuaternion(quaternion);
        
        particles.velocities[targetIndex * 3] = sprayDir.x;
        particles.velocities[targetIndex * 3 + 1] = sprayDir.y;
        particles.velocities[targetIndex * 3 + 2] = sprayDir.z;
      }
    }

    for (let i = 0; i < count; i++) {
      if (particles.lifetimes[i] > 0) {
        particles.lifetimes[i] -= delta * 0.45;
        
        pArray[i * 3] += particles.velocities[i * 3] * 0.15;
        pArray[i * 3 + 1] += particles.velocities[i * 3 + 1] * 0.15;
        pArray[i * 3 + 2] += particles.velocities[i * 3 + 2] * 0.15;
        
        particles.velocities[i * 3] *= 0.96;
        particles.velocities[i * 3 + 1] *= 0.96;
        particles.velocities[i * 3 + 2] *= 0.96;

        if (particles.lifetimes[i] <= 0) {
          particles.lifetimes[i] = 0;
          pArray[i * 3] = 9999;
        }
      }
    }
    
    posAttr.needsUpdate = true;
  });

  return (
    <points ref={mesh} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={count}
          array={particles.positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial 
        size={0.5} 
        color="#ffffff" 
        transparent 
        opacity={0.3} 
        blending={THREE.AdditiveBlending} 
        depthWrite={false}
        sizeAttenuation={true}
      />
    </points>
  );
};

const PlayerModel = ({ active }: { active: boolean }) => {
  return (
    <group>
      {/* Pilot body */}
      <mesh position={[0, 0, 0]}>
        <capsuleGeometry args={[0.3, 0.5, 4, 16]} />
        <meshStandardMaterial color="#eeeeee" metalness={0.5} roughness={0.1} />
      </mesh>
      {/* Helmet Visor - Pointing forward (towards -Z) */}
      <mesh position={[0, 0.35, -0.2]}>
        <sphereGeometry args={[0.15, 16, 16, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
        <meshStandardMaterial color="#111" metalness={1} roughness={0} />
      </mesh>
      
      {/* Extinguisher - Now pointing BACKWARD to push you FORWARD */}
      <group position={[0.2, -0.2, 0.2]} rotation={[-Math.PI * 0.3, 0, 0]}>
        <mesh>
          <cylinderGeometry args={[0.08, 0.08, 0.4, 12]} />
          <meshStandardMaterial color="#d32f2f" />
        </mesh>
        {/* Nozzle pointing backward */}
        <mesh position={[0, 0.2, 0]} rotation={[0, 0, 0]}>
          <cylinderGeometry args={[0.01, 0.03, 0.1, 8]} />
          <meshStandardMaterial color="#222" />
        </mesh>
        {active && <pointLight position={[0, 0.3, 0]} intensity={4} color="#ffffff" distance={4} />}
      </group>
    </group>
  );
};

const Player = ({ resetFlag }: { resetFlag: number }) => {
  const { camera } = useThree();
  const [ref, api] = useSphere(() => ({
    mass: 1,
    position: [0, 5, 0],
    linearDamping: 0.1,
    angularDamping: 0.4,
  }));

  const [firing, setFiring] = useState(false);
  const playerGroup = useRef<THREE.Group>(null!);
  const currentRotation = useRef(new THREE.Euler(0, 0, 0));
  
  // Standard Third Person Camera Offset (Behind the back)
  const cameraOffset = new THREE.Vector3(0, 1.8, 5.0);
  const lookAtOffset = new THREE.Vector3(0, 0.5, -5.0);

  const [particlePos, setParticlePos] = useState(new THREE.Vector3());
  const [particleQuat, setParticleQuat] = useState(new THREE.Quaternion());

  useEffect(() => {
    if (resetFlag > 0) {
      api.position.set(0, 5, 0);
      api.velocity.set(0, 0, 0);
      api.angularVelocity.set(0, 0, 0);
      currentRotation.current.set(0, 0, 0);
    }
  }, [resetFlag, api]);

  useFrame((state) => {
    if (!ref.current || !playerGroup.current) return;

    // Mouse control for aiming
    const targetRotY = -state.mouse.x * Math.PI;
    const targetRotX = state.mouse.y * Math.PI * 0.3;
    
    currentRotation.current.y = THREE.MathUtils.lerp(currentRotation.current.y, targetRotY, 0.1);
    currentRotation.current.x = THREE.MathUtils.lerp(currentRotation.current.x, targetRotX, 0.1);

    playerGroup.current.rotation.copy(currentRotation.current);

    if (firing) {
      // Newton's 3rd Law: Extinguisher fires backward (+Z), pushes player FORWARD (-Z)
      const direction = new THREE.Vector3(0, 0, -1.5).applyEuler(currentRotation.current);
      const force = 18;
      api.applyForce([direction.x * force, direction.y * force, direction.z * force], [0, 0, 0]);
    }

    const pos = new THREE.Vector3();
    ref.current.getWorldPosition(pos);
    playerGroup.current.position.copy(pos);

    // Update nozzle position for particles (now behind the player)
    const nozzleLocal = new THREE.Vector3(0.2, -0.2, 0.4);
    const worldNozzle = nozzleLocal.applyQuaternion(playerGroup.current.quaternion).add(pos);
    particlePos.copy(worldNozzle);
    particleQuat.copy(playerGroup.current.quaternion);

    // Smooth camera follow
    const idealOffset = cameraOffset.clone().applyEuler(currentRotation.current).add(pos);
    const idealLookAt = lookAtOffset.clone().applyEuler(currentRotation.current).add(pos);
    
    camera.position.lerp(idealOffset, 0.1);
    camera.lookAt(idealLookAt);
  });

  useEffect(() => {
    const onDown = () => setFiring(true);
    const onUp = () => setFiring(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  return (
    <>
      <mesh ref={ref as any} visible={false}>
        <sphereGeometry args={[0.5]} />
      </mesh>
      <group ref={playerGroup}>
        <PlayerModel active={firing} />
      </group>
      <Particles 
          active={firing} 
          position={particlePos} 
          quaternion={particleQuat} 
      />
    </>
  );
};

interface ObstacleProps {
  position: [number, number, number];
  size: [number, number, number];
  color?: string;
  emissive?: string;
  metalness?: number;
  key?: string | number;
}

const Obstacle = ({ position, size, color = "#2a2a2a", emissive = "#000000", metalness = 0.6 }: ObstacleProps) => {
  const [ref] = useBox(() => ({ type: 'Static', position, args: size }));
  return (
    <mesh ref={ref as any}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} metalness={metalness} roughness={0.4} emissive={emissive} />
    </mesh>
  );
};

const CyberScene = () => {
  return (
    <>
      <ambientLight intensity={0.05} />
      <pointLight position={[0, 20, 0]} intensity={2} color="#ff00ff" distance={100} />
      <pointLight position={[20, 5, 20]} intensity={3} color="#00ffff" distance={60} />
      <fog attach="fog" args={['#020202', 20, 100]} />
      
      <Obstacle position={[0, -0.5, 0]} size={[100, 1, 100]} color="#111" metalness={0.9} />
      <Obstacle position={[0, 40.5, 0]} size={[100, 1, 100]} color="#111" metalness={0.9} />

      {[-40, -20, 0, 20, 40].map((x) => 
        [-40, -20, 0, 20, 40].map((z) => (
          <group key={`${x}-${z}`}>
            <Obstacle position={[x, 20, z]} size={[2, 40, 2]} color="#111" emissive="#002244" />
            <pointLight position={[x, 10, z]} intensity={0.5} color="#00ffff" distance={10} />
          </group>
        ))
      )}

      {Array.from({ length: 15 }).map((_, i) => (
        <Obstacle 
          key={`block-${i}`} 
          position={[
            (Math.random() - 0.5) * 60,
            Math.random() * 30 + 5,
            (Math.random() - 0.5) * 60
          ]} 
          size={[5, 5, 5]}
          color="#222"
          emissive={i % 3 === 0 ? "#440022" : "#000000"}
        />
      ))}

      {Array.from({ length: 10 }).map((_, i) => (
        <Obstacle 
          key={`beam-${i}`}
          position={[0, Math.random() * 35 + 2, (i - 5) * 15]}
          size={[100, 0.4, 0.4]}
          color="#111"
          emissive="#ff0080"
        />
      ))}

      <Obstacle position={[-50, 20, 0]} size={[1, 40, 100]} color="#050505" />
      <Obstacle position={[50, 20, 0]} size={[1, 40, 100]} color="#050505" />
      <Obstacle position={[0, 20, -50]} size={[100, 40, 1]} color="#050505" />
      <Obstacle position={[0, 20, 50]} size={[100, 40, 1]} color="#050505" />
    </>
  );
};

const VoidScene = () => {
  return (
    <>
      <Stars radius={150} depth={50} count={7000} factor={4} saturation={0} fade speed={1.5} />
      <ambientLight intensity={0.3} />
      <pointLight position={[50, 50, 50]} intensity={1.5} />
      
      {Array.from({ length: 50 }).map((_, i) => (
        <Obstacle 
          key={`void-obstacle-${i}`} 
          position={[
            (Math.random() - 0.5) * 150,
            (Math.random() - 0.5) * 150,
            (Math.random() - 0.5) * 150
          ]} 
          size={[
            Math.random() * 8 + 2,
            Math.random() * 8 + 2,
            Math.random() * 8 + 2
          ]}
        />
      ))}

      <Obstacle position={[0, -75, 0]} size={[300, 2, 300]} />
      <Obstacle position={[0, 75, 0]} size={[300, 2, 300]} />
    </>
  );
};

export default function App() {
  const [sceneMode, setSceneMode] = useState<SceneMode>('VOID');
  const [resetFlag, setResetFlag] = useState(0);

  const handleReset = () => {
    setResetFlag(prev => prev + 1);
  };

  return (
    <div className="w-full h-screen bg-black relative overflow-hidden">
      <div className="absolute top-8 left-8 z-10 pointer-events-none select-none">
        <h1 className="text-5xl font-black text-white tracking-tighter uppercase italic leading-none">Extinguisher</h1>
        <h1 className="text-5xl font-black text-red-600 tracking-tighter uppercase italic leading-none">Pilot</h1>
        <div className="h-1 w-32 bg-red-600 mt-2" />
        <p className="text-white/40 font-mono text-[10px] mt-2 tracking-widest uppercase">EVA Unit 01 // {sceneMode} SECTOR</p>
      </div>

      <div className="absolute top-8 right-8 z-20 flex flex-col gap-2">
        <button 
          onClick={() => setSceneMode(prev => prev === 'VOID' ? 'CYBER' : 'VOID')}
          className="group relative flex items-center justify-center p-3 border border-white/20 bg-black/40 hover:bg-white/10 transition-all duration-300 backdrop-blur-md w-48"
        >
           <div className="text-[10px] font-mono tracking-widest text-white/60 uppercase">
             View: <span className="text-red-500 font-bold ml-1">{sceneMode}</span>
           </div>
           <div className="absolute -inset-0.5 border border-red-600/30 group-hover:border-red-600 transition-colors pointer-events-none" />
        </button>

        <button 
          onClick={handleReset}
          className="group relative flex items-center justify-center p-3 border border-white/20 bg-red-900/20 hover:bg-red-900/40 transition-all duration-300 backdrop-blur-md w-48"
        >
           <div className="text-[10px] font-mono tracking-widest text-white/80 uppercase">
             Emergency Reset
           </div>
           <div className="absolute -inset-0.5 border border-white/10 group-hover:border-white/30 transition-colors pointer-events-none" />
        </button>
      </div>

      <div className="absolute bottom-8 left-8 z-10 pointer-events-none text-white/40 text-[10px] font-mono tracking-widest uppercase flex flex-col gap-1">
        <p><span className="text-white bg-red-600 px-1 mr-2">HOLD CLICK</span> ACTIVATE EXTINGUISHER</p>
        <p><span className="text-white bg-white/20 px-1 mr-2">MOUSE</span> AIM DIRECTION</p>
      </div>

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <div className="w-12 h-12 border border-white/10 rounded-full flex items-center justify-center">
            <div className="w-6 h-[1px] bg-white/20 absolute" />
            <div className="h-6 w-[1px] bg-white/20 absolute" />
        </div>
      </div>

      <Canvas shadows gl={{ antialias: true }}>
        <PerspectiveCamera makeDefault fov={60} />
        <Environment preset={sceneMode === 'VOID' ? "city" : "night"} />
        <Suspense fallback={null}>
          <Physics gravity={[0, 0, 0]}>
            <Player resetFlag={resetFlag} />
            {sceneMode === 'VOID' ? <VoidScene /> : <CyberScene />}
          </Physics>
        </Suspense>
      </Canvas>
      
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,transparent_0%,black_90%)]" />
    </div>
  );
}
