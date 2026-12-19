import * as THREE from 'three';
import { createRider } from '../../src/map/riderModel';

// Ba góc nhìn: chính diện, 3/4 trước, bên hông. Hệ toạ độ giống lớp bản đồ: +X trước, +Z lên.
const views: Array<[string, THREE.Vector3]> = [
  ['Chính diện', new THREE.Vector3(5, 0, 1.4)],
  ['Góc 3/4 trước', new THREE.Vector3(3.6, -3.4, 2.2)],
  ['Bên hông', new THREE.Vector3(0.2, -5, 1.3)],
  ['Từ trên cao (như trên bản đồ)', new THREE.Vector3(-2.5, -3.5, 5.5)],
];
const row = document.getElementById('row')!;
for (const [label, eye] of views) {
  const fig = document.createElement('figure');
  const canvas = document.createElement('canvas');
  canvas.width = 420; canvas.height = 420;
  const cap = document.createElement('figcaption');
  cap.textContent = label;
  fig.append(canvas, cap);
  row.append(fig);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0x17232a);
  const scene = new THREE.Scene();
  const rider = createRider();
  scene.add(rider.root);
  // mặt đường đỏ giả lập dưới xe để xem tương phản (chỉ trong trang xem thử)
  const road = new THREE.Mesh(new THREE.BoxGeometry(6, 0.9, 0.08), new THREE.MeshBasicMaterial({ color: 0xd8433a }));
  road.position.z = -0.04;
  scene.add(road);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  cam.up.set(0, 0, 1);
  cam.position.copy(eye);
  cam.lookAt(0.05, 0, 0.95);
  renderer.render(scene, cam);
}
(window as unknown as { __ready: boolean }).__ready = true;
