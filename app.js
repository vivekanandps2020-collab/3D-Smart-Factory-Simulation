import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ---- APP STATE & CONFIG ----
const STATES = {
    IDLE: 'IDLE',
    CONVEYOR_1: 'CONVEYOR ACTIVE',
    SCANNING: 'SCANNING',
    ROTATOR_DETOUR: 'DETOUR TO ROTATOR',
    ROTATING: 'ROTATING',
    CONVEYOR_2: 'CONVEYOR CONTINUE',
    ROBOT_APPROACH_PICK: 'ROBOT APPROACHING',
    ROBOT_PICK: 'ROBOT PICKING',
    ROBOT_APPROACH_CONTROL: 'ROBOT LIFTING',
    ROBOT_TO_CONTROL: 'ROBOT TO CONTROL',
    QUALITY_PAUSE: '2s QUALITY PAUSE',
    LIFT_UP: 'HUB LIFT RISING',
    ROBOT_TO_HUB: 'ROBOT TO HUB LIFT',
    CONFIRMATION: 'CONFIRMING PART',
    LIFT_DOWN: 'HUB LIFT LOWERING',
    ROBOT_TO_NOK: 'ROBOT TO NOK BIN',
    ALARM: 'SYSTEM ALARM'
};

const UI = {
    stateDisplay: document.getElementById('state-display'),
    timerDisplay: document.getElementById('timer-display'),
    partTypeDisplay: document.getElementById('part-type-display'),
    nokCountDisplay: document.getElementById('nok-count-display'),
    progressFill: document.getElementById('progress-fill'),
    btnStart: document.getElementById('btn-start'),
    btnReset: document.getElementById('btn-reset'),
    btnFault: document.getElementById('btn-fault'),
    btnAlarmReset: document.getElementById('btn-alarm-reset'),
    alarmOverlay: document.getElementById('alarm-overlay'),
    alarmReason: document.getElementById('alarm-reason')
};

let currentState = STATES.IDLE;
let timeElapsed = 0;
let processTimer = 0;
let isFaulted = false;
let simulateMissing = false;
let watchdogTimer = 0;
let watchdogLimit = 10.0;
let isRunning = false;
let partIsSquare = false;
let partIsOk = true;
let isWaitingForPickup = false;
let nokParts = [];
const MAX_NOK = 5;

// ---- THREE.JS INIT ----
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1117);
scene.fog = new THREE.FogExp2(0x0d1117, 0.015);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 15, 25);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0, 0);

// ---- LIGHTS ----
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
dirLight.position.set(10, 20, 10);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 1024;
dirLight.shadow.mapSize.height = 1024;
scene.add(dirLight);

const pointLight = new THREE.PointLight(0x58a6ff, 1.5, 20);
pointLight.position.set(-6, 5, 0); // Scanner light
scene.add(pointLight);

// ---- MATERIALS ----
const matMetal = new THREE.MeshStandardMaterial({ color: 0x8b949e, roughness: 0.4, metalness: 0.8 });
const matDark = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.8, metalness: 0.2 });
const matRobot = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.1 });
const matRobotJoint = new THREE.MeshStandardMaterial({ color: 0xd29922, roughness: 0.5, metalness: 0.9 });
const matScanner = new THREE.MeshStandardMaterial({ color: 0x58a6ff, emissive: 0x1f4b8f, transparent: true, opacity: 0.8 });
const matFloor = new THREE.MeshStandardMaterial({ color: 0x090c10, roughness: 0.9 });
const matSquare = new THREE.MeshStandardMaterial({ color: 0x3fb950 });
const matCylinder = new THREE.MeshStandardMaterial({ color: 0xf85149 });

// ---- SCENE OBJECTS ----

// Floor
const floorGeo = new THREE.PlaneGeometry(50, 50);
const floor = new THREE.Mesh(floorGeo, matFloor);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Grid
const grid = new THREE.GridHelper(50, 50, 0x30363d, 0x161b22);
grid.position.y = 0.01;
scene.add(grid);

// Conveyor
const conveyorBody = new THREE.Mesh(new THREE.BoxGeometry(16, 1, 3), matDark);
conveyorBody.position.set(-8, 0.5, 0);
conveyorBody.castShadow = true;
conveyorBody.receiveShadow = true;
scene.add(conveyorBody);

// Scanner
const scannerArchGeo = new THREE.BoxGeometry(1, 4, 3.5);
const scanner = new THREE.Mesh(scannerArchGeo, matScanner);
scanner.position.set(-6, 2, 0);
scanner.castShadow = true;
scene.add(scanner);

// Rotator
const rotatorBase = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 1, 32), matDark);
rotatorBase.position.set(-2, 0.5, 4);
rotatorBase.receiveShadow = true;
scene.add(rotatorBase);

const rotatorPlatter = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.2, 32), matMetal);
rotatorPlatter.position.set(0, 0.6, 0);
rotatorPlatter.castShadow = true;
rotatorBase.add(rotatorPlatter);

// Control Station
const controlStation = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), matDark);
controlStation.position.set(3, 1, 4);
controlStation.castShadow = true;
controlStation.receiveShadow = true;
scene.add(controlStation);
const controlPointLight = new THREE.PointLight(0x3fb950, 0, 5); // Glows green during pause
controlStation.add(controlPointLight);
controlPointLight.position.y = 1.5;

// NOK Box
const nokBoxMat = new THREE.MeshStandardMaterial({ color: 0x8b0000, transparent: true, opacity: 0.3, wireframe: false, roughness: 0.1, metalness: 0.5 });
const nokBox = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 2.5), nokBoxMat);
nokBox.position.set(3, 0.75, 7.5); // Placed next to control station
scene.add(nokBox);

// Hub Lift
const hubLiftBase = new THREE.Mesh(new THREE.BoxGeometry(2, 8, 2), matDark);
hubLiftBase.position.set(8, 4, -2.5); // Moved backwards so it doesnt swallow the platform and part
hubLiftBase.castShadow = true;
scene.add(hubLiftBase);

const hubPlatform = new THREE.Mesh(new THREE.BoxGeometry(3, 0.2, 3), matMetal);
hubPlatform.position.set(8, 0.5, 0); // starts low
hubPlatform.castShadow = true;
scene.add(hubPlatform);

// The Part
const squareGeo = new THREE.BoxGeometry(1, 1, 1);
const cylinderGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
let part = new THREE.Mesh(squareGeo, matSquare);
part.position.set(-15, 1.5, 0);
part.castShadow = true;
scene.add(part);

// Robot Arm (simplified kinematics hierarchy)
const robotGroup = new THREE.Group();
robotGroup.position.set(2, 0, 0);
scene.add(robotGroup);

const rBase = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2, 1, 32), matDark);
rBase.position.y = 0.5;
robotGroup.add(rBase);

const rWaist = new THREE.Group();
rWaist.position.y = 1;
robotGroup.add(rWaist);

const rPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 2, 32), matRobotJoint);
rPillar.position.y = 1;
rWaist.add(rPillar);

const rShoulderBase = new THREE.Group();
rShoulderBase.position.y = 2;
rWaist.add(rShoulderBase);

const rArm1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4, 0.5), matRobot);
rArm1.position.y = 2; // half height
rShoulderBase.add(rArm1);

const rElbowBase = new THREE.Group();
rElbowBase.position.y = 4;
rShoulderBase.add(rElbowBase);

const rArm2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, 0.5), matRobot);
rArm2.position.y = 1.5;
rElbowBase.add(rArm2);

const rWristBase = new THREE.Group();
rWristBase.position.y = 3;
rElbowBase.add(rWristBase);

const rEffector = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1), matRobotJoint);
rWristBase.add(rEffector);

// Waypoints for animations
const waypoints = {
    part: {
        spawn: new THREE.Vector3(-15, 1.5, 0),
        scan: new THREE.Vector3(-6, 1.5, 0),
        rotator: new THREE.Vector3(-2, 1.6, 4),
        conveyorEnd: new THREE.Vector3(0, 1.5, 0),
        controlStation: new THREE.Vector3(3, 2.5, 4),
        liftTop: new THREE.Vector3(8, 6.6, 0)
    },
    robot: {
        idle: { waist: 0, shoulder: Math.PI / 6, elbow: -Math.PI / 3, wrist: Math.PI / 6 },
        approachRotator: { waist: Math.PI / 2.15, shoulder: 0, elbow: -Math.PI / 2, wrist: Math.PI / 4 }, // Elevated hovering point
        approachConveyor: { waist: Math.PI, shoulder: 0, elbow: -Math.PI / 2, wrist: Math.PI / 4 },       // Elevated hovering point
        approachControl: { waist: Math.PI / 12, shoulder: 0, elbow: -Math.PI / 2, wrist: Math.PI / 4 }    // Elevated hovering point
    }
};

function getRobotIK(targetPos) {
    let dx = targetPos.x - 2;
    // target Y is part center. we want wrist to be 0.75 units above part center
    let dy = targetPos.y - 3 + 0.75;
    let dz = targetPos.z - 0;

    let R = Math.sqrt(dx * dx + dz * dz);
    let waist = -Math.atan2(dz, dx);

    let L1 = 4.0;
    let L2 = 3.0;
    let D = Math.sqrt(R * R + dy * dy);
    if (D > L1 + L2 - 0.01) D = L1 + L2 - 0.01;

    let alpha = Math.atan2(R, dy);
    // Law of cosines for the angles
    let clamp = (val) => Math.max(-1, Math.min(1, val));
    let beta = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
    let gamma = Math.acos(clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2)));

    let shoulder = -(alpha - beta);
    let elbow = -(Math.PI - gamma);
    let wrist = -Math.PI - (shoulder + elbow); // point effector straight down

    return { waist, shoulder, elbow, wrist };
}

let currentRobotTarget = waypoints.robot.idle;
let currentPartPosTarget = null;
let partIsAttachedToRobot = false;

// ---- LOGIC & ANIMATION ----
function setUIState(stateStr) {
    currentState = stateStr;
    UI.stateDisplay.innerText = stateStr;
    UI.stateDisplay.className = 'value'; // reset

    if (stateStr === STATES.IDLE) UI.stateDisplay.classList.add('state-idle');
    else if (stateStr === STATES.ALARM) UI.stateDisplay.classList.add('state-alarm');
    else UI.stateDisplay.classList.add('state-active');

    // Progress bar fill based on state
    const order = Object.values(STATES);
    const idx = order.indexOf(stateStr);
    const pct = idx > 0 ? (idx / (order.length - 2)) * 100 : 0;
    UI.progressFill.style.width = isFaulted ? '100%' : `${pct}%`;
    if (isFaulted) UI.progressFill.style.backgroundColor = 'var(--accent-red)';
    else UI.progressFill.style.backgroundColor = 'var(--accent-blue)';
}

function resetSimulation() {
    part.position.copy(waypoints.part.spawn);
    part.visible = true;
    partIsAttachedToRobot = false;
    currentPartPosTarget = null;
    currentRobotTarget = waypoints.robot.idle;
    hubPlatform.position.y = 0.5;
    rotatorPlatter.rotation.y = 0;
    controlPointLight.intensity = 0;

    timeElapsed = 0;
    processTimer = 0;
    watchdogTimer = 0;
    isFaulted = false;
    simulateMissing = false;
    isRunning = false;
    isWaitingForPickup = false;
    partIsOk = true;

    // Clear NOK bin ONLY if it was explicitly full and caused a fault
    if (nokParts.length >= MAX_NOK) {
        nokParts.forEach(p => scene.remove(p));
        nokParts = [];
        UI.nokCountDisplay.innerText = `0 / ${MAX_NOK}`;
    }

    UI.alarmOverlay.classList.add('hidden');
    UI.btnReset.disabled = true;
    UI.btnStart.disabled = false;
    UI.btnFault.disabled = false;

    // reset visuals
    setUIState(STATES.IDLE);
    // Force a color wipe on the progress bar since it wasn't clearing properly from fault red
    UI.progressFill.style.width = '0%';
    UI.progressFill.style.backgroundColor = 'var(--accent-blue)';
}

function triggerFault(reason) {
    isFaulted = true;
    isRunning = false;
    UI.alarmReason.innerText = reason;
    UI.alarmOverlay.classList.remove('hidden');
    setUIState(STATES.ALARM);
    UI.btnReset.disabled = false;
    UI.btnStart.disabled = true;
    UI.btnFault.disabled = true;
}

UI.btnStart.addEventListener('click', () => {
    if (isFaulted || isRunning) return;

    // Fully reset part state for consecutive runs
    part.position.copy(waypoints.part.spawn);
    part.rotation.set(0, 0, 0);
    part.visible = true;

    // Randomize part type and quality
    partIsSquare = Math.random() > 0.5;
    partIsOk = Math.random() > 0.3; // 30% chance of failing

    part.geometry = partIsSquare ? squareGeo : cylinderGeo;
    part.material = partIsSquare ? matSquare : matCylinder;
    UI.partTypeDisplay.innerText = partIsSquare ? 'Square' : 'Cylinder';

    isRunning = true;
    isWaitingForPickup = true;
    timeElapsed = 0;
    processTimer = 0;
    watchdogTimer = 0;
    simulateMissing = false; // ensure this is clear when starting!
    currentPartPosTarget = waypoints.part.scan;

    setUIState(STATES.CONVEYOR_1);
    UI.btnStart.disabled = true;
});

UI.btnReset.addEventListener('click', resetSimulation);
UI.btnAlarmReset.addEventListener('click', resetSimulation);

UI.btnFault.addEventListener('click', () => {
    if (isFaulted || isRunning) return;

    // Fully reset part state for consecutive runs
    part.position.copy(waypoints.part.spawn);
    part.rotation.set(0, 0, 0);
    part.visible = false; // INVISIBLE!

    UI.partTypeDisplay.innerText = 'None';

    isRunning = true;
    isWaitingForPickup = true;
    simulateMissing = true;
    timeElapsed = 0;
    processTimer = 0;
    watchdogTimer = 0;
    currentPartPosTarget = waypoints.part.scan;

    setUIState(STATES.CONVEYOR_1);
    UI.btnStart.disabled = true;
    UI.btnFault.disabled = true;
});

function lerp(start, end, amt) {
    return (1 - amt) * start + amt * end;
}

function isRobotReady() {
    return Math.abs(rWaist.rotation.y - currentRobotTarget.waist) < 0.05 &&
        Math.abs(rShoulderBase.rotation.z - currentRobotTarget.shoulder) < 0.05 &&
        Math.abs(rElbowBase.rotation.z - currentRobotTarget.elbow) < 0.05 &&
        Math.abs(rWristBase.rotation.z - currentRobotTarget.wrist) < 0.05;
}

const clock = new THREE.Clock();

function update(dt) {
    if (isFaulted) return;

    if (isRunning) {
        if (isWaitingForPickup) {
            watchdogTimer += dt;
            UI.timerDisplay.innerText = watchdogTimer.toFixed(1) + 's';

            if (watchdogTimer > watchdogLimit) {
                triggerFault("Part Not Reached Pickup in 10s.");
                return;
            }
        } else {
            // Keep updating the timer display for total cycle time if desired
        }

        // Removed the deferred checking here, because btnFault now triggers the fault instantly.

        // State Machine
        switch (currentState) {
            case STATES.CONVEYOR_1:
                if (!simulateMissing) {
                    if (part.position.distanceTo(waypoints.part.scan) < 0.1) {
                        processTimer = 0;
                        setUIState(STATES.SCANNING);
                    } else {
                        part.position.lerp(waypoints.part.scan, dt * 2);
                    }
                }
                // If missing, we simulate an empty belt. It will sit here until watchdog expires!
                break;

            case STATES.SCANNING:
                processTimer += dt;
                matScanner.emissiveIntensity = 2 + Math.sin(processTimer * 20);
                // Pause for 1.5 seconds at the scanner to visualize checking
                if (processTimer > 1.5) {
                    matScanner.emissiveIntensity = 1;
                    if (partIsSquare) {
                        currentPartPosTarget = waypoints.part.rotator;
                        setUIState(STATES.ROTATOR_DETOUR);
                    } else {
                        currentPartPosTarget = waypoints.part.conveyorEnd;
                        setUIState(STATES.CONVEYOR_2);
                    }
                }
                break;

            case STATES.ROTATOR_DETOUR:
                part.position.lerp(waypoints.part.rotator, dt * 3);
                if (part.position.distanceTo(waypoints.part.rotator) < 0.1) {
                    processTimer = 0;
                    setUIState(STATES.ROTATING);
                }
                break;

            case STATES.ROTATING:
                processTimer += dt;
                rotatorPlatter.rotation.y += dt * Math.PI;
                part.rotation.y = rotatorPlatter.rotation.y;
                if (processTimer > 1.5) {
                    setUIState(STATES.ROBOT_APPROACH_PICK);
                    currentRobotTarget = waypoints.robot.approachRotator; // 1. Raise arm UP first
                    isWaitingForPickup = false;
                }
                break;

            case STATES.CONVEYOR_2:
                part.position.lerp(waypoints.part.conveyorEnd, dt * 2);
                if (part.position.distanceTo(waypoints.part.conveyorEnd) < 0.1) {
                    setUIState(STATES.ROBOT_APPROACH_PICK);
                    currentRobotTarget = waypoints.robot.approachConveyor; // 1. Raise arm UP first
                    isWaitingForPickup = false;
                }
                break;

            case STATES.ROBOT_APPROACH_PICK:
                // wait for it to reach hover position over part
                if (isRobotReady()) {
                    setUIState(STATES.ROBOT_PICK);
                    // 2. Drop DOWN exactly to the part
                    if (partIsSquare) {
                        currentRobotTarget = getRobotIK(waypoints.part.rotator);
                    } else {
                        currentRobotTarget = getRobotIK(waypoints.part.conveyorEnd);
                    }
                }
                break;

            case STATES.ROBOT_PICK:
                // wait for robot to reach position fully down
                if (isRobotReady()) {
                    partIsAttachedToRobot = true;
                    setUIState(STATES.ROBOT_APPROACH_CONTROL);
                    currentRobotTarget = waypoints.robot.approachControl; // 1. Raise part UP
                }
                break;

            case STATES.ROBOT_APPROACH_CONTROL:
                if (isRobotReady()) {
                    setUIState(STATES.ROBOT_TO_CONTROL);
                    currentRobotTarget = getRobotIK(waypoints.part.controlStation); // 2. Drop down into control station
                }
                break;

            case STATES.ROBOT_TO_CONTROL:
                if (isRobotReady()) {
                    partIsAttachedToRobot = false;
                    part.position.copy(waypoints.part.controlStation);
                    part.rotation.set(0, 0, 0);
                    currentRobotTarget = waypoints.robot.idle;
                    processTimer = 0;
                    setUIState(STATES.QUALITY_PAUSE);
                }
                break;

            case STATES.QUALITY_PAUSE:
                processTimer += dt;
                controlPointLight.color.setHex(partIsOk ? 0x3fb950 : 0xf85149); // Green if OK, Red if NOK
                controlPointLight.intensity = Math.sin(processTimer * Math.PI) * 2;
                if (processTimer >= 2.0) {
                    controlPointLight.intensity = 0;
                    if (partIsOk) {
                        setUIState(STATES.LIFT_UP);
                    } else {
                        // Routing to NOK bin instead
                        setUIState(STATES.ROBOT_TO_NOK);
                        currentRobotTarget = waypoints.robot.approachControl; // Pull UP
                        partIsAttachedToRobot = false;
                        processTimer = 0;
                    }
                }
                break;

            case STATES.LIFT_UP:
                hubPlatform.position.y = lerp(hubPlatform.position.y, 6.5, dt * 3);
                if (hubPlatform.position.y > 6.4) {
                    setUIState(STATES.ROBOT_TO_HUB);
                    // 1. Move to hover over control station before diving down
                    currentRobotTarget = waypoints.robot.approachControl;
                    partIsAttachedToRobot = false; // Need to grab it first
                    processTimer = 0; // use to sequence approach
                }
                break;

            case STATES.ROBOT_TO_HUB:
                if (processTimer === 0 && isRobotReady()) {
                    currentRobotTarget = getRobotIK(waypoints.part.controlStation); // Dive to part
                    processTimer = 1;
                } else if (processTimer === 1 && isRobotReady()) {
                    partIsAttachedToRobot = true; // Grab
                    currentRobotTarget = waypoints.robot.approachControl; // Pull UP
                    processTimer = 2;
                } else if (processTimer === 2 && isRobotReady()) {
                    // Hover HIGH over the hub lift to avoid side-collision with the elevated platform
                    let elevatedHub = new THREE.Vector3().copy(waypoints.part.liftTop);
                    elevatedHub.y += 2.5;
                    currentRobotTarget = getRobotIK(elevatedHub);
                    processTimer = 3;
                } else if (processTimer === 3 && isRobotReady()) {
                    currentRobotTarget = getRobotIK(waypoints.part.liftTop); // Dive down to place
                    processTimer = 4;
                } else if (processTimer === 4 && isRobotReady()) {
                    partIsAttachedToRobot = false; // Drop it
                    part.position.copy(waypoints.part.liftTop);
                    part.rotation.set(0, 0, 0);
                    currentRobotTarget = waypoints.robot.idle; // Return to idle
                    processTimer = 5;
                } else if (processTimer === 5 && isRobotReady()) {
                    processTimer = 0;
                    setUIState(STATES.CONFIRMATION);
                }
                break;

            case STATES.ROBOT_TO_NOK:
                if (processTimer === 0 && isRobotReady()) {
                    currentRobotTarget = getRobotIK(waypoints.part.controlStation); // Dive to part
                    processTimer = 1;
                } else if (processTimer === 1 && isRobotReady()) {
                    partIsAttachedToRobot = true; // Grab
                    currentRobotTarget = waypoints.robot.approachControl; // Pull UP
                    processTimer = 2;
                } else if (processTimer === 2 && isRobotReady()) {
                    // Hover HIGH over the NOK box
                    let dropPos = new THREE.Vector3(3, 0.75 + (nokParts.length * 1.05), 7.5);
                    let hoverPos = dropPos.clone();
                    hoverPos.y += 2.0;
                    currentRobotTarget = getRobotIK(hoverPos);
                    processTimer = 3;
                } else if (processTimer === 3 && isRobotReady()) {
                    let dropPos = new THREE.Vector3(3, 0.75 + (nokParts.length * 1.05), 7.5);
                    currentRobotTarget = getRobotIK(dropPos); // Dive down to place inside bin stack
                    processTimer = 4;
                } else if (processTimer === 4 && isRobotReady()) {
                    partIsAttachedToRobot = false; // Drop it

                    // Clone the part so it visually stays in the bin while we reset the main part
                    let nokClone = part.clone();
                    let dropPos = new THREE.Vector3(3, 0.75 + (nokParts.length * 1.05), 7.5);
                    nokClone.position.copy(dropPos);

                    // Apply realistic scattering/tilt to NOK parts
                    nokClone.rotation.y = Math.random() * Math.PI;
                    nokClone.rotation.z = (Math.random() - 0.5) * 0.2;

                    scene.add(nokClone);
                    nokParts.push(nokClone);
                    UI.nokCountDisplay.innerText = `${nokParts.length} / ${MAX_NOK}`;

                    part.visible = false;
                    currentRobotTarget = waypoints.robot.idle; // Return to idle
                    processTimer = 5;
                } else if (processTimer === 5 && isRobotReady()) {
                    processTimer = 0;
                    isRunning = false;
                    UI.btnStart.disabled = false;
                    UI.btnFault.disabled = false;
                    setUIState(STATES.IDLE);

                    if (nokParts.length >= MAX_NOK) {
                        triggerFault("NOK Bin Full. Please Empty (Manual Reset).");
                    }
                }
                break;

            case STATES.CONFIRMATION:
                processTimer += dt;
                // Final sensor check - simulate missing part directly triggers fault if clicked
                if (processTimer > 1.0) {
                    setUIState(STATES.LIFT_DOWN);
                }
                break;

            case STATES.LIFT_DOWN:
                hubPlatform.position.y = lerp(hubPlatform.position.y, 0.5, dt * 3);
                part.position.y = hubPlatform.position.y + 0.1; // ride the lift down
                if (hubPlatform.position.y < 0.6) {
                    // Done!
                    isRunning = false;
                    part.visible = false;
                    UI.btnStart.disabled = false;
                    UI.btnFault.disabled = false; // re-enable fault button for next cycle
                    setUIState(STATES.IDLE);
                }
                break;
        }
    } else {
        UI.timerDisplay.innerText = '0.0s';
    }

    // Animate Robot smoothly
    rWaist.rotation.y = lerp(rWaist.rotation.y, currentRobotTarget.waist, dt * 4);
    rShoulderBase.rotation.z = lerp(rShoulderBase.rotation.z, currentRobotTarget.shoulder, dt * 4);
    rElbowBase.rotation.z = lerp(rElbowBase.rotation.z, currentRobotTarget.elbow, dt * 4);
    rWristBase.rotation.z = lerp(rWristBase.rotation.z, currentRobotTarget.wrist, dt * 4);

    // Attach part to robot effector if grabbed
    if (partIsAttachedToRobot) {
        const dummy = new THREE.Vector3();
        rEffector.getWorldPosition(dummy);
        part.position.copy(dummy);

        // Fine-tune attachment point based on shape and target height
        const offset = partIsSquare ? 0.75 : 0.75;
        part.position.y -= offset;

        // Tilt the part slightly to match the angle of the wrist/effector
        const effectorRot = new THREE.Euler();
        rEffector.getWorldQuaternion(new THREE.Quaternion()).setFromEuler(effectorRot);
        part.rotation.z = effectorRot.z;
    }
}

function render() {
    requestAnimationFrame(render);

    const dt = Math.min(clock.getDelta(), 0.1);
    controls.update();
    update(dt);

    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// START
resetSimulation();
render();
