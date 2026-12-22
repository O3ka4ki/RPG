/**
 * board.js - Apple Dark風 デスティニーボード（パン・ズーム・ノード移動・カテゴリジャンプ）
 */
import { CATEGORIES } from './default-data.js';

export class DestinyBoardController {
  constructor(viewportEl, canvasEl, svgEl, nodesEl, { onNodeClick, onNodeMoved }) {
    this.viewport = viewportEl;
    this.canvas = canvasEl;
    this.svg = svgEl;
    this.nodesContainer = nodesEl;
    this.onNodeClick = onNodeClick;
    this.onNodeMoved = onNodeMoved;

    this.panX = 0;
    this.panY = 0;
    this.zoom = 0.72;
    this.nodes = [];

    this.isDraggingViewport = false;
    this.draggingNodeId = null;
    this.startX = 0;
    this.startY = 0;
    this.nodeStartX = 0;
    this.nodeStartY = 0;
    this.isNodeMoved = false;
    this.pinchDist = null;
    this.pinchZoom = 1;

    this.bindEvents();
  }

  bindEvents() {
    if (!this.viewport) return;

    // Mouse Pan
    this.viewport.addEventListener('mousedown', (e) => {
      if (e.target.closest('.board-node') || e.target.closest('.board-floating')) return;
      this.isDraggingViewport = true;
      this.startX = e.clientX - this.panX;
      this.startY = e.clientY - this.panY;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isDraggingViewport) {
        this.panX = e.clientX - this.startX;
        this.panY = e.clientY - this.startY;
        this.applyTransform();
      } else if (this.draggingNodeId) {
        const node = this.nodes.find((n) => n.id === this.draggingNodeId);
        if (node) {
          const dx = e.clientX - this.startX;
          const dy = e.clientY - this.startY;
          if (Math.hypot(dx, dy) > 4) this.isNodeMoved = true;
          if (this.isNodeMoved) {
            node.x = Math.round(this.nodeStartX + dx / this.zoom);
            node.y = Math.round(this.nodeStartY + dy / this.zoom);
            this.render(this.nodes);
          }
        }
      }
    });

    window.addEventListener('mouseup', () => {
      if (this.draggingNodeId && this.isNodeMoved && this.onNodeMoved) {
        this.onNodeMoved();
      }
      this.isDraggingViewport = false;
      this.draggingNodeId = null;
      this.isNodeMoved = false;
    });

    // Touch Pan & Pinch Zoom
    this.viewport.addEventListener(
      'touchstart',
      (e) => {
        if (e.target.closest('.board-floating')) return;
        if (e.touches.length === 1) {
          if (e.target.closest('.board-node')) return;
          this.isDraggingViewport = true;
          this.startX = e.touches[0].clientX - this.panX;
          this.startY = e.touches[0].clientY - this.panY;
        } else if (e.touches.length === 2) {
          this.isDraggingViewport = false;
          this.pinchDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          this.pinchZoom = this.zoom;
        }
      },
      { passive: true }
    );

    this.viewport.addEventListener(
      'touchmove',
      (e) => {
        if (this.isDraggingViewport && e.touches.length === 1) {
          e.preventDefault();
          this.panX = e.touches[0].clientX - this.startX;
          this.panY = e.touches[0].clientY - this.startY;
          this.applyTransform();
        } else if (e.touches.length === 2 && this.pinchDist) {
          e.preventDefault();
          const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          if (dist > 0) {
            this.zoom = Math.min(2.2, Math.max(0.28, this.pinchZoom * (dist / this.pinchDist)));
            this.applyTransform();
          }
        } else if (this.draggingNodeId && e.touches.length === 1) {
          e.preventDefault();
          const node = this.nodes.find((n) => n.id === this.draggingNodeId);
          if (node) {
            const dx = e.touches[0].clientX - this.startX;
            const dy = e.touches[0].clientY - this.startY;
            if (Math.hypot(dx, dy) > 6) this.isNodeMoved = true;
            if (this.isNodeMoved) {
              node.x = Math.round(this.nodeStartX + dx / this.zoom);
              node.y = Math.round(this.nodeStartY + dy / this.zoom);
              this.render(this.nodes);
            }
          }
        }
      },
      { passive: false }
    );

    window.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) this.pinchDist = null;
      if (e.touches.length === 0) {
        if (this.draggingNodeId && this.isNodeMoved && this.onNodeMoved) {
          this.onNodeMoved();
        }
        this.isDraggingViewport = false;
        this.draggingNodeId = null;
        this.isNodeMoved = false;
      }
    });

    // Wheel Zoom
    this.viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextZoom = Math.min(2.2, Math.max(0.28, this.zoom * factor));
        const rect = this.viewport.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        this.panX = mx - (mx - this.panX) * (nextZoom / this.zoom);
        this.panY = my - (my - this.panY) * (nextZoom / this.zoom);
        this.zoom = nextZoom;
        this.applyTransform();
      },
      { passive: false }
    );
  }

  applyTransform() {
    if (this.canvas) {
      this.canvas.style.transform = `translate3d(${this.panX}px, ${this.panY}px, 0) scale(${this.zoom})`;
    }
  }

  zoomBy(factor) {
    const rect = this.viewport.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const nextZoom = Math.min(2.2, Math.max(0.28, this.zoom * factor));
    this.panX = cx - (cx - this.panX) * (nextZoom / this.zoom);
    this.panY = cy - (cy - this.panY) * (nextZoom / this.zoom);
    this.zoom = nextZoom;
    this.applyTransform();
  }

  focusOnNode(nodeId = 'root_main', targetZoom = null) {
    const node = this.nodes.find((n) => n.id === nodeId) || this.nodes[0];
    if (!node || !this.viewport) return;
    const rect = this.viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (targetZoom !== null) this.zoom = targetZoom;
    this.panX = rect.width / 2 - node.x * this.zoom;
    this.panY = rect.height / 2 - node.y * this.zoom;
    this.applyTransform();
  }

  render(nodes) {
    this.nodes = nodes || [];
    if (!this.nodesContainer || !this.svg) return;

    const nodeMap = new Map(this.nodes.map((n) => [n.id, n]));
    this.svg.innerHTML = '';
    this.nodesContainer.innerHTML = '';

    // 1. Edges
    this.nodes.forEach((node) => {
      if (!node.parentId) return;
      const parent = nodeMap.get(node.parentId);
      if (!parent) return;

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', parent.x);
      line.setAttribute('y1', parent.y);
      line.setAttribute('x2', node.x);
      line.setAttribute('y2', node.y);

      const catColor = CATEGORIES[node.category]?.color || '#FFD60A';
      const parentDone = (parent.level || 0) > 0;
      const nodeDone = (node.level || 0) > 0;

      if (parentDone && nodeDone) {
        line.setAttribute('stroke', catColor);
        line.setAttribute('stroke-width', '3.5');
        line.setAttribute('stroke-opacity', '0.9');
      } else if (parentDone) {
        line.setAttribute('stroke', catColor);
        line.setAttribute('stroke-width', '2.2');
        line.setAttribute('stroke-opacity', '0.45');
        line.setAttribute('stroke-dasharray', '6 6');
      } else {
        line.setAttribute('stroke', 'rgba(255,255,255,0.12)');
        line.setAttribute('stroke-width', '1.8');
      }
      this.svg.appendChild(line);
    });

    // 2. Nodes
    this.nodes.forEach((node) => {
      const el = document.createElement('div');
      const parent = node.parentId ? nodeMap.get(node.parentId) : null;
      const unlocked = !parent || (parent.level || 0) > 0;
      const cur = node.level || 0;
      const max = node.maxLevel || 1;
      const catColor = CATEGORIES[node.category]?.color || '#FFD60A';

      let stateClass = 'locked';
      if (cur >= max) stateClass = 'mastered';
      else if (cur > 0) stateClass = 'in-progress';
      else if (unlocked) stateClass = 'unlockable';

      el.className = `board-node ${stateClass}${node.id === 'root_main' ? ' root-node' : ''}`;
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
      el.style.setProperty('--node-accent', catColor);

      const badgeText = cur >= max ? 'MAX' : cur > 0 ? `${cur}/${max}` : node.icon || '⭐';

      el.innerHTML = `
        <div class="node-ring">
          <span class="node-badge-val">${badgeText}</span>
        </div>
        <div class="node-title-pill">${escapeHtml(node.title)}</div>
      `;

      el.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        this.draggingNodeId = node.id;
        this.nodeStartX = node.x;
        this.nodeStartY = node.y;
        this.startX = e.clientX;
        this.startY = e.clientY;
        this.isNodeMoved = false;
      });

      el.addEventListener(
        'touchstart',
        (e) => {
          if (e.touches.length === 1) {
            e.stopPropagation();
            this.draggingNodeId = node.id;
            this.nodeStartX = node.x;
            this.nodeStartY = node.y;
            this.startX = e.touches[0].clientX;
            this.startY = e.touches[0].clientY;
            this.isNodeMoved = false;
          }
        },
        { passive: true }
      );

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.isNodeMoved && this.onNodeClick) {
          this.onNodeClick(node);
        }
      });

      this.nodesContainer.appendChild(el);
    });
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
