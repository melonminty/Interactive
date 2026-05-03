import './style.css'
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// --- SETUP CƠ BẢN , VÀO CODE GIỮ NGUYÊN (giữ nguyên) ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87CEEB); 

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const light = new THREE.DirectionalLight(0xffffff, 2);
light.position.set(5, 5, 5);
scene.add(light);
scene.add(new THREE.AmbientLight(0xffffff, 0.5));

// --- BIẾN TOÀN CỤC ---
let player = null; // Bé cá (người chơi)
const npcs = []; // Mảng chứa NPC
let activeNPC = null; 
let isTalking = false; // Trạng thái hội thoại

// Các biến phục vụ camera lerp/slerp mượt mà
const originalCameraPos = new THREE.Vector3();
const originalCameraQuat = new THREE.Quaternion();
const targetCameraPos = new THREE.Vector3();
const targetCameraQuat = new THREE.Quaternion();

// DOM Elements (giữ nguyên)
const promptEl = document.getElementById('interact-prompt');
const chatContainerEl = document.getElementById('chat-container');
const chatTextEl = document.getElementById('chat-text');

// --- BỘ THEO DÕI PHÍM WASD (giữ nguyên) ---
const keys = { w: false, a: false, s: false, d: false };

window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (keys.hasOwnProperty(key) && !isTalking) keys[key] = true;
});

window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (keys.hasOwnProperty(key)) keys[key] = false;
});

// --- LOAD MODELS ---
const loader = new GLTFLoader();

// Load Player (Fish)
loader.load('/fish.glb', (gltf) => {
    player = gltf.scene;
    scene.add(player);
    // Đặt camera bám theo sau lưng con cá lúc ban đầu
    camera.position.set(0, 2, 5);
});

// Hàm Load NPC
function loadNPC(modelName, position, rotationEuler, dialogueData, modelRotationCorrection = 0, scale = 1) {
    loader.load(`/${modelName}`, (gltf) => {
        const model = gltf.scene;

        model.rotation.set(0, modelRotationCorrection, 0);

        const npcGroup = new THREE.Group();
        npcGroup.add(model); 

        npcGroup.position.copy(position);
        npcGroup.rotation.set(rotationEuler.x, rotationEuler.y, rotationEuler.z);
        npcGroup.scale.set(scale, scale, scale);

        scene.add(npcGroup);
        
        npcs.push({
            model: npcGroup, 
            innerModel: model,
            dialogue: dialogueData
        });
    });
}

// =========================================================================
// DATA NHÂN VẬT ĐÃ ĐƯỢC NÂNG CẤP CHỨA OPTIONS NÚT BẤM
// =========================================================================

loadNPC('cute_octopus.glb', new THREE.Vector3(5, 0, 0), new THREE.Euler(0, -Math.PI/2, 0), {
    text: "Tớ háo hức tới bữa tiệc của Khánh quá!",
    options: [
        { label: "Tớ thì không.", action: endChat } // Chỉ có nút tạm biệt
    ]
}, Math.PI); 

loadNPC('sponge_bob.glb', new THREE.Vector3(-8, 0, -3), new THREE.Euler(0, Math.PI/4, 0), {
    text: "Cậu có thấy Gary đâu không?",
    options: [
        { label: "Để tớ giúp!", action: startGaryQuest }, // Nút nhận nhiệm vụ
        { label: "Ok bro!", action: endChat }           // Nút từ chối/tạm biệt
    ]
}, 0, 0.6);

loadNPC('stupid.glb', new THREE.Vector3(0, 0, -10), new THREE.Euler(0, 0, 0), {
    text: "Ơ... tớ quên đường tới bữa tiệc của Khánh rồiTT",
    options: [
        { label: "Seriously bro?", action: endChat }
    ]
}, 0, 0.01);


// --- LOGIC HỘI THOẠI & CAMERA ---
function startChat(npc) {
    if (isTalking) return;
    isTalking = true;
    
    // 1. Đổi UI Text
    promptEl.classList.add('hidden');
    chatTextEl.innerText = npc.dialogue.text; // Sửa thành .dialogue.text
    chatContainerEl.classList.remove('hidden');

    // 2. TẠO NÚT BẤM LINH HOẠT
    const optionsContainer = document.querySelector('.chat-options');
    optionsContainer.innerHTML = ''; // Xóa sạch các nút cũ của nhân vật trước

    // Duyệt qua mảng options và tạo nút tương ứng
    npc.dialogue.options.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'chat-btn';
        btn.innerText = opt.label;
        btn.addEventListener('click', opt.action); // Gắn hàm action vào nút
        optionsContainer.appendChild(btn);
    });

    // ==========================================
    // MỚI: XOAY NPC NHÌN VỀ PHÍA PLAYER
    // ==========================================
    // Lưu lại góc quay ban đầu của NPC để lát nói chuyện xong trả về
    if (!npc.originalQuat) {
        npc.originalQuat = new THREE.Quaternion();
    }
    npc.originalQuat.copy(npc.model.quaternion);

    // Ép NPC nhìn thẳng vào vị trí của Player
    const lookTarget = player.position.clone();
    lookTarget.y = npc.model.position.y; // Khóa trục Y để nó không bị ngửa mặt lên trời hay cắm đầu xuống đất
    npc.model.lookAt(lookTarget);

    // A. Ẩn model người chơi để không bị vướng camera hội thoại
    if (player) player.visible = false; 

    // B. Tính tâm chính xác của NPC (để căn tâm camera)
    const npcBox = new THREE.Box3().setFromObject(npc.model);
    const npcCenter = new THREE.Vector3();
    npcBox.getCenter(npcCenter);

    // C. Hướng hội thoại (từ NPC đến Player)
    const vecNPCToPlayer = new THREE.Vector3().subVectors(player.position, npc.model.position);
    vecNPCToPlayer.y = 0;
    vecNPCToPlayer.normalize();

    // D. Đặt camera cận cảnh dọc theo hướng hội thoại
    const cameraDistance = 2.0; // Khoảng cách hội thoại (có thể điều chỉnh)
    targetCameraPos.copy(npcCenter).addScaledVector(vecNPCToPlayer, cameraDistance);

    // E. Khóa mục tiêu (LookAt) vào chính tâm NPC để đưa nó về chính giữa màn hình
    const targetLookAt = npcCenter.clone();

    // F. Áp dụng góc xoay cho camera giả để lấy targetQuaternion
    const dummyCamera = camera.clone();
    dummyCamera.position.copy(targetCameraPos);
    dummyCamera.lookAt(targetLookAt);
    targetCameraQuat.copy(dummyCamera.quaternion);
}

// --- HÀM KẾT THÚC HỘI THOẠI (DÙNG CHUNG) ---
function endChat() {
    isTalking = false; 
    chatContainerEl.classList.add('hidden'); 
    if (player) player.visible = true; 
    if (activeNPC && activeNPC.originalQuat) {
        activeNPC.model.quaternion.copy(activeNPC.originalQuat);
    }
}

// --- HÀM NHẬN NHIỆM VỤ GARY ---
function startGaryQuest() {
    endChat(); // Đóng khung chat lại
    console.log("=== ĐÃ NHẬN NHIỆM VỤ TÌM GARY ===");
    // Tạm thời alert để bạn biết nó hoạt động
    alert("Nhiệm vụ mới: Đi tìm Gary!"); 
    
    // -> PASTE CODE LOGIC NHIỆM VỤ CỦA BẠN VÀO ĐÂY <-
}

// Lắng nghe phím E để tương tác (giữ nguyên)
window.addEventListener('keydown', (e) => {
    if ((e.key === 'e' || e.key === 'E') && activeNPC && !isTalking) {
        startChat(activeNPC);
    }
});

// Resizing (giữ nguyên)
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- RENDER LOOP ---
function animate() {
    requestAnimationFrame(animate);

    if (!isTalking) {
        // Trả camera về vị trí cũ một cách mượt mà (giữ nguyên)
        camera.position.lerp(originalCameraPos, 0.05);
        camera.quaternion.slerp(originalCameraQuat, 0.05);

        let closestNPC = null;
        let minDistance = 4.0; // Khoảng cách tương tác

        if (player) {
            // Code di chuyển WASD và xoay cá (giữ nguyên)
            const moveSpeed = 0.1; 
            const direction = new THREE.Vector3();

            if (keys.w) direction.z -= 1; 
            if (keys.s) direction.z += 1; 
            if (keys.a) direction.x -= 1; 
            if (keys.d) direction.x += 1; 

            if (direction.lengthSq() > 0) {
                direction.normalize(); 
                player.position.addScaledVector(direction, moveSpeed);

                const targetRotation = Math.atan2(direction.x, direction.z);
                let diff = targetRotation - player.rotation.y;
                diff = Math.atan2(Math.sin(diff), Math.cos(diff));
                player.rotation.y += diff * 0.15;
            }

            // Logic check khoảng cách NPC (giữ nguyên)
            npcs.forEach(npc => {
                const dist = player.position.distanceTo(npc.model.position);
                if (dist < minDistance) {
                    minDistance = dist;
                    closestNPC = npc;
                }
            });
            
            // Camera bám theo sau đuôi con cá
            originalCameraPos.set(player.position.x, player.position.y + 2, player.position.z + 5);
            originalCameraQuat.setFromEuler(new THREE.Euler(-0.2, 0, 0));
        }

        if (closestNPC) {
            promptEl.classList.remove('hidden');
            activeNPC = closestNPC;
        } else {
            promptEl.classList.add('hidden');
            activeNPC = null;
        }

    } else {
        // ĐANG NÓI CHUYỆN: camera từ từ di chuyển tới góc nhìn cận cảnh NPC
        camera.position.lerp(targetCameraPos, 0.05);
        camera.quaternion.slerp(targetCameraQuat, 0.05);
    }

    renderer.render(scene, camera);
}
animate();