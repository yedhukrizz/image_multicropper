import { useState, useRef, useEffect, useCallback } from 'react';
import './App.css';
import * as pdfjsLib from 'pdfjs-dist';
import { MousePointer2, Square, Lasso, Scissors, Type, Grid3X3, Maximize, Trash2, Hand, Crop, Undo2, Redo2, PanelRight, PanelRightClose, Plus, X, Info, RefreshCcw, ZoomIn, ZoomOut, Download, Sparkles, Monitor, Smartphone, FolderOpen, CheckCircle2, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

type Mode = 'select' | 'rect' | 'lasso' | 'slice' | 'guide' | 'text' | 'pan';
type HandleType = 'tl' | 'tr' | 'bl' | 'br' | 't' | 'r' | 'b' | 'l' | 'move';

export interface Rect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  name?: string;
}

export interface LassoRegion {
  id: string;
  points: { x: number; y: number }[];
  name?: string;
  pixelMask?: {
    w: number;
    h: number;
    mask: Uint8Array;
  };
}

export interface Guide {
  id: string;
  type: 'h' | 'v';
  pos: number;
}

export interface TextNode {
  id: string;
  x: number;
  y: number;
  text: string;
  bgColor?: string;
  textColor?: string;
  fontSize?: number;
  fontFamily?: string;
}

interface HistoryState {
  rects: Rect[];
  guides: Guide[];
  texts: TextNode[];
  lassos: LassoRegion[];
}

interface HoverState {
  rectId: string;
  handle: HandleType;
}

interface DragState {
  rectId?: string;
  textId?: string;
  lassoId?: string;
  handle: HandleType | 'text-move' | 'lasso-move';
  startPos: { x: number, y: number };
  startRect?: Rect;
  startText?: TextNode;
  startLasso?: LassoRegion;
}

export interface TabData {
  id: string;
  name: string;
}

function Editor({ isActive, onFileLoaded, tabsUI }: { isActive: boolean, onFileLoaded?: (name: string) => void, tabsUI?: React.ReactNode }) {
  const [isBooting, setIsBooting] = useState(true);
  const [bootFade, setBootFade] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 768 : true
  );
  const [isAboutOpen, setIsAboutOpen] = useState(false);

  useEffect(() => {
    const timer1 = setTimeout(() => setBootFade(true), 1500);
    const timer2 = setTimeout(() => setIsBooting(false), 2700);
    return () => { clearTimeout(timer1); clearTimeout(timer2); };
  }, []);

  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageObj, setImageObj] = useState<HTMLImageElement | null>(null);
  const [isPdf, setIsPdf] = useState(false);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfPageNum, setPdfPageNum] = useState<number>(1);
  const [cachedPdfPageNum, setCachedPdfPageNum] = useState<number>(-1);
  const [pageCache, setPageCache] = useState<Record<number, string>>({});
  
  // 3D Transition State
  const [transitionState, setTransitionState] = useState<'idle' | 'next' | 'prev'>('idle');
  const [snapshotImg, setSnapshotImg] = useState<string | null>(null);
  const [noAnim, setNoAnim] = useState(false);
  const [isPdfRendering, setIsPdfRendering] = useState(false);
  const pageStatesRef = useRef<Record<number, { rects: Rect[], guides: Guide[], texts: TextNode[], lassos: LassoRegion[], history: HistoryState[], historyIndex: number }>>({});
  const [pendingTransitionReset, setPendingTransitionReset] = useState(false);

  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const [renamingRectId, setRenamingRectId] = useState<string | null>(null);
  
  const [mode, setMode] = useState<Mode>('select');
  const [selectedItem, setSelectedItem] = useState<{ id: string, type: 'rect' | 'text' | 'lasso' } | null>(null);
  
  const [rects, setRects] = useState<Rect[]>([]);
  const [lassos, setLassos] = useState<LassoRegion[]>([]);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [texts, setTexts] = useState<TextNode[]>([]);
  const [isDrawingLasso, setIsDrawingLasso] = useState(false);
  const [currentLassoPoints, setCurrentLassoPoints] = useState<{ x: number; y: number }[]>([]);
  const [guideOrientation, setGuideOrientation] = useState<'v' | 'h'>('v');
  const [hasAutoCaptured, setHasAutoCaptured] = useState(false);
  const [slicePoints, setSlicePoints] = useState<{ x: number; y: number }[]>([]);
  const [isSlicing, setIsSlicing] = useState(false);
  const [sliceEffect, setSliceEffect] = useState<{ points: { x: number; y: number }[]; progress: number } | null>(null);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'done' | 'error'>('idle');
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number; fileName: string }>({ current: 0, total: 0, fileName: '' });
  const [exportErrorMsg, setExportErrorMsg] = useState<string>('');

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; scale: number; midX: number; midY: number; panX: number; panY: number } | null>(null);
  
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Pan and Zoom
  const [scale, setScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isSpaceDown, setIsSpaceDown] = useState(false);
  const [isAltDown, setIsAltDown] = useState(false);
  
  const [isDrawing, setIsDrawing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isFitToPage, setIsFitToPage] = useState(false);
  const [isAnimatingFit, setIsAnimatingFit] = useState(false);
  const [startPos, setStartPos] = useState({ x: 0, y: 0 });
  const [currentMousePos, setCurrentMousePos] = useState({ x: 0, y: 0 });
  const [draggingGuideId, setDraggingGuideId] = useState<string | null>(null);

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const btn = target.closest('.btn') as HTMLElement;
      if (btn) {
        const rect = btn.getBoundingClientRect();
        btn.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
        btn.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
      }
    };
    document.addEventListener('mousemove', handleGlobalMouseMove);
    return () => document.removeEventListener('mousemove', handleGlobalMouseMove);
  }, []);

  const [hoverGuideId, setHoverGuideId] = useState<string | null>(null);
  const [hoverState, setHoverState] = useState<HoverState | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  
  const [gridRows, setGridRows] = useState<number>(2);
  const [gridCols, setGridCols] = useState<number>(2);
  const [autoCaptureMinSize, setAutoCaptureMinSize] = useState<number>(12);
  const [autoCaptureAlpha, setAutoCaptureAlpha] = useState<number>(50);
  const [autoCaptureSplitGap, setAutoCaptureSplitGap] = useState<number>(2);
  const [exportFormat, setExportFormat] = useState<'png' | 'ico'>('png');
  const [exportMode, setExportMode] = useState<'standard' | 'max'>('standard');
  const [icoSize, setIcoSize] = useState<number>(256);

  const [history, setHistory] = useState<HistoryState[]>([{ rects: [], guides: [], texts: [], lassos: [] }]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const pushHistory = useCallback((newRects: Rect[], newGuides: Guide[], newTexts: TextNode[], newLassos: LassoRegion[] = lassos) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push({ rects: newRects, guides: newGuides, texts: newTexts, lassos: newLassos });
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
    setRects(newRects);
    setGuides(newGuides);
    setTexts(newTexts);
    setLassos(newLassos);
  }, [history, historyIndex, lassos]);

  const undo = () => {
    if (historyIndex > 0) {
      const idx = historyIndex - 1;
      setHistoryIndex(idx);
      setRects(history[idx].rects);
      setGuides(history[idx].guides);
      setTexts(history[idx].texts);
      setLassos(history[idx].lassos || []);
      setSelectedItem(null);
    }
  };

  const redo = () => {
    if (historyIndex < history.length - 1) {
      const idx = historyIndex + 1;
      setHistoryIndex(idx);
      setRects(history[idx].rects);
      setGuides(history[idx].guides);
      setTexts(history[idx].texts);
      setLassos(history[idx].lassos || []);
      setSelectedItem(null);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isActive) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'v') setMode('select');
      if (e.key.toLowerCase() === 'r') setMode('rect');
      if (e.key.toLowerCase() === 'l') setMode('lasso');
      if (e.key.toLowerCase() === 'k') setMode('slice');
      if (e.key.toLowerCase() === 't') setMode('text');
      if (e.key === 'Alt') setIsAltDown(true);
      if (e.code === 'Space' && !isSpaceDown) {
        setIsSpaceDown(true);
        e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItem) {
        if (selectedItem.type === 'rect') {
          pushHistory(rects.filter(r => r.id !== selectedItem.id), guides, texts, lassos);
        } else if (selectedItem.type === 'lasso') {
          pushHistory(rects, guides, texts, lassos.filter(l => l.id !== selectedItem.id));
        } else {
          pushHistory(rects, guides, texts.filter(t => t.id !== selectedItem.id), lassos);
        }
        setSelectedItem(null);
      }
      if (e.key === 'ArrowLeft' && isPdf && pdfDoc && pdfPageNum > 1 && transitionState === 'idle') {
        triggerTransition('prev', pdfPageNum - 1);
      }
      if (e.key === 'ArrowRight' && isPdf && pdfDoc && pdfPageNum < pdfDoc.numPages && transitionState === 'idle') {
        triggerTransition('next', pdfPageNum + 1);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (!isActive) return;
      if (e.key === 'Alt') setIsAltDown(false);
      if (e.code === 'Space') setIsSpaceDown(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [isActive, isSpaceDown, selectedItem, rects, guides, texts, pushHistory, historyIndex, history]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheelNative = (e: WheelEvent) => {
      if (!isActive) return;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
      
      const rect = container.getBoundingClientRect();
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;

      const canvasX = (rawX - panOffset.x) / scale;
      const canvasY = (rawY - panOffset.y) / scale;

      const newScale = Math.min(Math.max(scale * zoomFactor, 0.1), 10);
      const newPanX = rawX - canvasX * newScale;
      const newPanY = rawY - canvasY * newScale;

      setScale(newScale);
      setPanOffset({ x: newPanX, y: newPanY });
    };
    container.addEventListener('wheel', onWheelNative, { passive: false });
    return () => container.removeEventListener('wheel', onWheelNative);
  }, [isActive, scale, panOffset]);

  const renderPdfPage = async (doc: pdfjsLib.PDFDocumentProxy, pageNum: number, highRes: boolean = true) => {
    const page = await doc.getPage(pageNum);
    const viewport = page.getViewport({ scale: highRes ? 2.0 : 0.5 });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/png');
  };

  useEffect(() => {
    const loadPdfPages = async () => {
      if (!pdfDoc) return;
      
      const isMobile = window.innerWidth <= 768;
      const neededPages = isMobile
        ? [pdfPageNum - 1, pdfPageNum, pdfPageNum + 1]
        : [pdfPageNum - 2, pdfPageNum - 1, pdfPageNum, pdfPageNum + 1, pdfPageNum + 2];
      
      // Load pages sequentially so we don't spam the worker
      for (let p of neededPages) {
        if (p >= 1 && p <= pdfDoc.numPages && !pageCache[p]) {
          try {
            const url = await renderPdfPage(pdfDoc, p, !isMobile);
            if (url) {
              setPageCache(prev => ({ ...prev, [p]: url }));
            }
          } catch (e) {
            console.error(e);
          }
        }
      }

      if (cachedPdfPageNum !== pdfPageNum) {
        // Find if we have it in cache now
        const curUrl = pageCache[pdfPageNum];
        if (curUrl) {
          const img = new Image();
          img.onload = () => {
            setImageObj(img);
            if (scale === 1 && panOffset.x === 0 && panOffset.y === 0) {
              calculateInitialScale(img.width, img.height);
            }
            setIsPdfRendering(false);
          };
          img.src = curUrl;
          setCachedPdfPageNum(pdfPageNum);
        } else {
          // Fallback if not cached yet
          setIsPdfRendering(true);
        }
      }
    };
    loadPdfPages();
  }, [pdfDoc, pdfPageNum, pageCache, cachedPdfPageNum, scale, panOffset]);

  useEffect(() => {
    if (imageSrc && !isPdf) {
      const img = new Image();
      img.onload = () => {
        setImageObj(img);
        calculateInitialScale(img.width, img.height);
      };
      img.src = imageSrc;
    }
    // eslint-disable-next-line
  }, [imageSrc, isPdf]);

  const calculateInitialScale = (imgW: number, imgH: number) => {
    if (!containerRef.current) return;
    const containerW = containerRef.current.clientWidth - 40;
    const containerH = containerRef.current.clientHeight - 40;
    const scaleX = containerW / imgW;
    const scaleY = containerH / imgH;
    const newScale = Math.min(scaleX, scaleY, 1);
    setScale(newScale);
    setPanOffset({ 
      x: (containerW - imgW * newScale) / 2, 
      y: (containerH - imgH * newScale) / 2 
    });
  };

  const animateToFit = (imgW: number, imgH: number) => {
    setIsAnimatingFit(true);
    calculateInitialScale(imgW, imgH);
    setTimeout(() => setIsAnimatingFit(false), 400);
  };

  const closeAbout = () => {
    setIsAboutOpen(false);
  };

  const getCarouselClass = (offset: number) => {
    let effectiveOffset = offset;
    if (transitionState === 'next') effectiveOffset -= 1;
    if (transitionState === 'prev') effectiveOffset += 1;
    
    if (effectiveOffset < -2) return 'page-hidden-left';
    if (effectiveOffset === -2) return 'page-far-left';
    if (effectiveOffset === -1) return 'page-left';
    if (effectiveOffset === 0) return 'page-center';
    if (effectiveOffset === 1) return 'page-right';
    if (effectiveOffset === 2) return 'page-far-right';
    return 'page-hidden-right';
  };

  const triggerTransition = (direction: 'next' | 'prev', newPageNum: number) => {
    // Save current page state
    pageStatesRef.current[pdfPageNum] = { rects, guides, texts, lassos, history, historyIndex };

    const canvas = canvasRef.current;
    if (canvas) {
      const snap = document.createElement('canvas');
      snap.width = canvas.width;
      snap.height = canvas.height;
      const ctx = snap.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#121212';
        ctx.fillRect(0, 0, snap.width, snap.height);
        ctx.drawImage(canvas, 0, 0);
        setSnapshotImg(snap.toDataURL('image/png'));
      }
    }
    setTransitionState(direction);
    
    setTimeout(() => {
      let swapped = false;
      const nextImgStr = pageCache[newPageNum];
      if (nextImgStr) {
        const img = new Image();
        img.onload = () => {
          setImageObj(img);
          if (isFitToPage) animateToFit(img.width, img.height);
        };
        img.src = nextImgStr;
        setCachedPdfPageNum(newPageNum);
        swapped = true;
      }

      if (!swapped) setIsPdfRendering(true);

      setPdfPageNum(newPageNum);
      
      const nextState = pageStatesRef.current[newPageNum];
      if (nextState) {
        setRects(nextState.rects);
        setGuides(nextState.guides);
        setTexts(nextState.texts);
        setLassos(nextState.lassos || []);
        setHistory(nextState.history);
        setHistoryIndex(nextState.historyIndex);
      } else {
        setRects([]);
        setGuides([]);
        setTexts([]);
        setLassos([]);
        setHistory([{ rects: [], guides: [], texts: [], lassos: [] }]);
        setHistoryIndex(0);
      }

      setActiveTextId(null);
      setPendingTransitionReset(true);
    }, 800);
  };

  useEffect(() => {
    if (pendingTransitionReset && !isPdfRendering) {
      setNoAnim(true);
      setTransitionState('idle');
      setSnapshotImg(null);
      setPendingTransitionReset(false);
      
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setNoAnim(false);
        });
      });
    }
  }, [pendingTransitionReset, isPdfRendering]);

  useEffect(() => {
    drawCanvas();
    // eslint-disable-next-line
  }, [imageObj, rects, lassos, isDrawingLasso, currentLassoPoints, isSlicing, slicePoints, sliceEffect, guides, isDrawing, currentMousePos, scale, panOffset, hoverGuideId, hoverState, dragState, texts, transitionState, selectedItem, isAltDown]);

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas || !imageObj) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = imageObj.width;
    canvas.height = imageObj.height;

    ctx.drawImage(imageObj, 0, 0);

    if (mode === 'guide' || guides.length > 0) {
      ctx.lineWidth = 2 / scale;
      guides.forEach(g => {
        ctx.strokeStyle = (hoverGuideId === g.id || draggingGuideId === g.id) ? '#D4FF00' : '#E5E5E5';
        ctx.beginPath();
        if (g.type === 'h') {
          ctx.moveTo(0, g.pos);
          ctx.lineTo(canvas.width, g.pos);
        } else {
          ctx.moveTo(g.pos, 0);
          ctx.lineTo(g.pos, canvas.height);
        }
        ctx.stroke();
      });
    }

    ctx.setLineDash([]);
    rects.forEach((r, i) => {
      const isSelected = selectedItem?.type === 'rect' && selectedItem.id === r.id;
      
      if (isSelected) {
        ctx.shadowColor = '#00a0ff';
        ctx.shadowBlur = 20 / scale;
        ctx.strokeStyle = '#00a0ff';
      } else {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#D4FF00';
      }

      ctx.lineWidth = isSelected ? 6 / scale : 4 / scale;
      ctx.fillStyle = isSelected ? 'rgba(0, 160, 255, 0.2)' : 'rgba(212, 255, 0, 0.3)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      ctx.shadowBlur = 0;
      ctx.fillStyle = isSelected ? '#00a0ff' : '#D4FF00';
      const name = r.name || `Section ${i + 1}`;
      ctx.font = `bold ${16 / scale}px Inter, sans-serif`;
      ctx.textBaseline = 'top';
      const textWidth = ctx.measureText(name).width;
      ctx.fillRect(r.x, r.y - (24 / scale), textWidth + (16 / scale), 24 / scale);
      ctx.fillStyle = isSelected ? '#fff' : '#000';
      ctx.fillText(name, r.x + (8 / scale), r.y - (20 / scale));

      if (mode === 'rect' || isSelected) {
        const handleSize = 10 / scale;
        ctx.fillStyle = isSelected ? '#00a0ff' : '#D4FF00';
        const drawHandle = (x: number, y: number) => {
          ctx.fillRect(x - handleSize / 2, y - handleSize / 2, handleSize, handleSize);
        };
        drawHandle(r.x, r.y);
        drawHandle(r.x + r.w / 2, r.y);
        drawHandle(r.x + r.w, r.y);
        drawHandle(r.x + r.w, r.y + r.h / 2);
        drawHandle(r.x + r.w, r.y + r.h);
        drawHandle(r.x + r.w / 2, r.y + r.h);
        drawHandle(r.x, r.y + r.h);
        drawHandle(r.x, r.y + r.h / 2);
      }
    });

    ctx.shadowBlur = 0;
    texts.forEach(t => {
      if (t.id !== activeTextId) {
        const isSelected = selectedItem?.type === 'text' && selectedItem.id === t.id;
        if (isSelected) {
          ctx.shadowColor = '#00a0ff';
          ctx.shadowBlur = 15 / scale;
        } else {
          ctx.shadowBlur = 0;
        }

        const fontSize = t.fontSize || 24;
        const fontFam = t.fontFamily || 'Inter';
        ctx.font = `bold ${fontSize / scale}px ${fontFam}, sans-serif`;
        ctx.textBaseline = 'top';
        const textWidth = ctx.measureText(t.text).width;
        
        ctx.fillStyle = t.bgColor || '#D4FF00';
        const padX = (fontSize / 2) / scale;
        const padY = (fontSize / 3) / scale;
        
        ctx.beginPath();
        ctx.roundRect(t.x - padX, t.y - padY, textWidth + padX * 2, (fontSize * 1.3 / scale) + padY * 2, 8 / scale);
        
        if (isSelected) {
          ctx.strokeStyle = '#00a0ff';
          ctx.lineWidth = 4 / scale;
          ctx.stroke();
        }
        
        ctx.fill();
        ctx.fillStyle = t.textColor || '#000000';
        ctx.fillText(t.text, t.x, t.y);
      }
    });
    ctx.shadowBlur = 0;

    if (isAltDown && selectedItem?.type === 'rect') {
      const r = rects.find(rect => rect.id === selectedItem.id);
      if (r) {
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        ctx.strokeStyle = '#00a0ff';
        ctx.setLineDash([5 / scale, 5 / scale]);
        ctx.lineWidth = 1 / scale;
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx, canvas.height);
        ctx.moveTo(0, cy);
        ctx.lineTo(canvas.width, cy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#00a0ff';
        ctx.beginPath();
        ctx.arc(cx, cy, 4 / scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (isDrawing && mode === 'rect') {
      const x = Math.min(startPos.x, currentMousePos.x);
      const y = Math.min(startPos.y, currentMousePos.y);
      const w = Math.abs(currentMousePos.x - startPos.x);
      const h = Math.abs(currentMousePos.y - startPos.y);
      
      ctx.strokeStyle = '#FF0055'; 
      ctx.lineWidth = 4 / scale;
      ctx.fillStyle = 'rgba(255, 0, 85, 0.2)'; 
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }

    // Draw saved multi-lasso regions
    lassos.forEach((l, i) => {
      if (l.points.length < 3) return;
      const isSelected = selectedItem?.type === 'lasso' && selectedItem.id === l.id;
      ctx.save();
      if (isSelected) {
        ctx.shadowColor = '#00a0ff';
        ctx.shadowBlur = 20 / scale;
        ctx.strokeStyle = '#00a0ff';
      } else {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#D4FF00';
      }
      ctx.lineWidth = isSelected ? 5 / scale : 3 / scale;
      ctx.fillStyle = isSelected ? 'rgba(0, 160, 255, 0.22)' : 'rgba(212, 255, 0, 0.25)';

      ctx.beginPath();
      ctx.moveTo(l.points[0].x, l.points[0].y);
      for (let p = 1; p < l.points.length; p++) {
        ctx.lineTo(l.points[p].x, l.points[p].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Label badge at bounding box top-left
      const minX = Math.min(...l.points.map(pt => pt.x));
      const minY = Math.min(...l.points.map(pt => pt.y));
      ctx.shadowBlur = 0;
      ctx.fillStyle = isSelected ? '#00a0ff' : '#D4FF00';
      const name = l.name || `Lasso ${i + 1}`;
      ctx.font = `bold ${16 / scale}px Inter, sans-serif`;
      ctx.textBaseline = 'top';
      const textWidth = ctx.measureText(name).width;
      ctx.fillRect(minX, minY - (24 / scale), textWidth + (16 / scale), 24 / scale);
      ctx.fillStyle = isSelected ? '#fff' : '#000';
      ctx.fillText(name, minX + (8 / scale), minY - (20 / scale));
      ctx.restore();
    });

    // Draw in-progress lasso
    if (isDrawingLasso && currentLassoPoints.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#FF0055';
      ctx.lineWidth = 3 / scale;
      ctx.fillStyle = 'rgba(255, 0, 85, 0.18)';
      ctx.beginPath();
      ctx.moveTo(currentLassoPoints[0].x, currentLassoPoints[0].y);
      for (let p = 1; p < currentLassoPoints.length; p++) {
        ctx.lineTo(currentLassoPoints[p].x, currentLassoPoints[p].y);
      }
      ctx.stroke();
      ctx.fillStyle = '#FF0055';
      ctx.beginPath();
      ctx.arc(currentLassoPoints[0].x, currentLassoPoints[0].y, 6 / scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw active freehand Slice stroke (thin precision line)
    if (isSlicing && slicePoints.length > 1) {
      ctx.save();
      ctx.shadowColor = '#D4FF00';
      ctx.shadowBlur = 8 / scale;
      ctx.strokeStyle = '#FF0055';
      ctx.lineWidth = 2 / scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(slicePoints[0].x, slicePoints[0].y);
      for (let p = 1; p < slicePoints.length; p++) {
        ctx.lineTo(slicePoints[p].x, slicePoints[p].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw animated Slice slash flash
    if (sliceEffect && sliceEffect.points.length > 1) {
      const p = sliceEffect.progress;
      const alpha = Math.max(0, 1 - p);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = '#D4FF00';
      ctx.shadowBlur = (32 * (1 - p) + 8) / scale;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = ((12 * (1 - p)) + 2) / scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(sliceEffect.points[0].x, sliceEffect.points[0].y);
      for (let i = 1; i < sliceEffect.points.length; i++) {
        ctx.lineTo(sliceEffect.points[i].x, sliceEffect.points[i].y);
      }
      ctx.stroke();

      // Animated spark rings along the slice stroke
      const step = Math.max(1, Math.floor(sliceEffect.points.length / 4));
      for (let i = 0; i < sliceEffect.points.length; i += step) {
        const pt = sliceEffect.points[i];
        ctx.strokeStyle = '#D4FF00';
        ctx.lineWidth = 2 / scale;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (8 + p * 34) / scale, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  const isPointInPolygon = (pt: { x: number; y: number }, polygon: { x: number; y: number }[]) => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].x, yi = polygon[i].y;
      const xj = polygon[j].x, yj = polygon[j].y;
      const intersect = ((yi > pt.y) !== (yj > pt.y)) && (pt.x < ((xj - xi) * (pt.y - yi)) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const getLassoBounds = (points: { x: number; y: number }[]) => {
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };

  const zoomBy = (factor: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const canvasX = (cx - panOffset.x) / scale;
    const canvasY = (cy - panOffset.y) / scale;
    const newScale = Math.min(Math.max(scale * factor, 0.1), 10);
    setScale(newScale);
    setPanOffset({ x: cx - canvasX * newScale, y: cy - canvasY * newScale });
  };

  const getMousePos = (e: React.PointerEvent | React.MouseEvent) => {
    const container = containerRef.current;
    if (!container) return { x: 0, y: 0 };
    const rect = container.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    return {
      x: (rawX - panOffset.x) / scale,
      y: (rawY - panOffset.y) / scale
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageObj || transitionState !== 'idle') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-zoom & pan on touch devices
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      pinchStartRef.current = { dist, scale, midX, midY, panX: panOffset.x, panY: panOffset.y };
      setIsDrawing(false);
      setIsDrawingLasso(false);
      setIsSlicing(false);
      setSlicePoints([]);
      setIsPanning(false);
      setDragState(null);
      return;
    }

    const pos = getMousePos(e);
    const touchHit = e.pointerType === 'touch';
    
    if (isSpaceDown || mode === 'pan' || e.button === 1) {
      setIsPanning(true);
      setStartPos({ x: e.clientX, y: e.clientY });
      return;
    }

    if (mode === 'select') {
      const clickedText = texts.find(t => {
        const fontSize = t.fontSize || 24;
        const pad = (fontSize / 2) / scale;
        return pos.x >= t.x - pad && pos.x <= t.x + 200/scale && pos.y >= t.y - pad && pos.y <= t.y + (fontSize*2)/scale;
      });
      if (clickedText) {
        setSelectedItem({ id: clickedText.id, type: 'text' });
        setDragState({ textId: clickedText.id, handle: 'text-move', startPos: pos, startText: { ...clickedText } });
        return;
      }
      const hoveredGuide = findHoveredGuide(pos, touchHit);
      if (hoveredGuide) {
        setDraggingGuideId(hoveredGuide.id);
        return;
      }
      const rect = rects.find(r => pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h);
      if (rect) {
        let activeRect = rect;
        if (e.altKey) {
          const newId = Date.now().toString();
          activeRect = { ...rect, id: newId };
          pushHistory([...rects, activeRect], guides, texts, lassos);
        }
        
        setSelectedItem({ id: activeRect.id, type: 'rect' });
        setDragState({
          rectId: activeRect.id,
          handle: 'move',
          startPos: pos,
          startRect: { ...activeRect }
        });
        return;
      }
      const clickedLasso = [...lassos].reverse().find(l => l.points.length >= 3 && isPointInPolygon(pos, l.points));
      if (clickedLasso) {
        setSelectedItem({ id: clickedLasso.id, type: 'lasso' });
        setDragState({
          lassoId: clickedLasso.id,
          handle: 'lasso-move',
          startPos: pos,
          startLasso: { ...clickedLasso, points: clickedLasso.points.map(p => ({ ...p })) }
        });
        return;
      }
      setSelectedItem(null);
      setActiveTextId(null);
      setRenamingRectId(null);
      return;
    }

    if (mode === 'lasso') {
      const clickedLasso = [...lassos].reverse().find(l => l.points.length >= 3 && isPointInPolygon(pos, l.points));
      if (clickedLasso) {
        setSelectedItem({ id: clickedLasso.id, type: 'lasso' });
        setDragState({
          lassoId: clickedLasso.id,
          handle: 'lasso-move',
          startPos: pos,
          startLasso: { ...clickedLasso, points: clickedLasso.points.map(p => ({ ...p })) }
        });
        return;
      }
      setSelectedItem(null);
      setActiveTextId(null);
      setRenamingRectId(null);
      setIsDrawingLasso(true);
      setCurrentLassoPoints([pos]);
      return;
    }

    if (mode === 'slice') {
      setSelectedItem(null);
      setActiveTextId(null);
      setRenamingRectId(null);
      setIsSlicing(true);
      setSlicePoints([pos]);
      return;
    }

    if (mode === 'text') {
      const clickedText = texts.find(t => 
        pos.x >= t.x - 20/scale && pos.x <= t.x + 100/scale && pos.y >= t.y - 20/scale && pos.y <= t.y + 40/scale
      );
      if (clickedText) {
        setDragState({ textId: clickedText.id, handle: 'text-move', startPos: pos, startText: { ...clickedText } });
        setActiveTextId(clickedText.id);
        setSelectedItem({ id: clickedText.id, type: 'text' });
      } else {
        const newId = Date.now().toString();
        const newText: TextNode = { id: newId, x: pos.x, y: pos.y, text: '', bgColor: '#D4FF00', textColor: '#000000', fontSize: 24 };
        pushHistory(rects, guides, [...texts, newText], lassos);
        setActiveTextId(newId);
        setSelectedItem({ id: newId, type: 'text' });
      }
      return;
    }

    if (mode === 'rect') {
      const hovered = getHandleAtPos(pos, touchHit);
      if (hovered) {
        const rect = rects.find(r => r.id === hovered.rectId);
        if (rect) {
          let activeRect = rect;
          if (hovered.handle === 'move' && e.altKey) {
            const newId = Date.now().toString();
            activeRect = { ...rect, id: newId };
            pushHistory([...rects, activeRect], guides, texts, lassos);
          }
          
          setSelectedItem({ id: activeRect.id, type: 'rect' });
          setDragState({
            rectId: activeRect.id,
            handle: hovered.handle,
            startPos: pos,
            startRect: { ...activeRect }
          });
          return;
        }
      }
      setSelectedItem(null);
      setActiveTextId(null);
      setRenamingRectId(null);
      setIsDrawing(true);
      setStartPos(pos);
      setCurrentMousePos(pos);
    } else if (mode === 'guide') {
      const hovered = findHoveredGuide(pos, touchHit);
      if (hovered) {
        setDraggingGuideId(hovered.id);
      } else {
        const type: 'h' | 'v' = e.shiftKey ? 'h' : guideOrientation;
        const newGuides = [...guides, { id: Date.now().toString(), type, pos: type === 'h' ? pos.y : pos.x }];
        pushHistory(rects, newGuides, texts, lassos);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageObj || transitionState !== 'idle') return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const start = pinchStartRef.current;
      const container = containerRef.current;
      if (container && start.dist > 0) {
        const rect = container.getBoundingClientRect();
        const newScale = Math.min(Math.max(start.scale * (dist / start.dist), 0.1), 10);
        const rawMidX = start.midX - rect.left;
        const rawMidY = start.midY - rect.top;
        const canvasX = (rawMidX - start.panX) / start.scale;
        const canvasY = (rawMidY - start.panY) / start.scale;
        const curMidX = midX - rect.left;
        const curMidY = midY - rect.top;
        setScale(newScale);
        setPanOffset({ x: curMidX - canvasX * newScale, y: curMidY - canvasY * newScale });
      }
      return;
    }

    const touchHit = e.pointerType === 'touch';

    if (isPanning) {
      const dx = e.clientX - startPos.x;
      const dy = e.clientY - startPos.y;
      setPanOffset({ x: panOffset.x + dx, y: panOffset.y + dy });
      setStartPos({ x: e.clientX, y: e.clientY });
      return;
    }

    const pos = getMousePos(e);
    setCurrentMousePos(pos);

    if (isSlicing && mode === 'slice') {
      const last = slicePoints[slicePoints.length - 1];
      const minStep = 4 / scale;
      if (!last || Math.hypot(pos.x - last.x, pos.y - last.y) >= minStep) {
        setSlicePoints(prev => [...prev, pos]);
      }
      return;
    }
    if (isDrawingLasso && mode === 'lasso') {
      const last = currentLassoPoints[currentLassoPoints.length - 1];
      const minStep = 4 / scale;
      if (!last || Math.hypot(pos.x - last.x, pos.y - last.y) >= minStep) {
        setCurrentLassoPoints(prev => [...prev, pos]);
      }
      return;
    }

    if ((mode === 'lasso' || mode === 'select') && dragState && dragState.lassoId && dragState.startLasso) {
      const dx = pos.x - dragState.startPos.x;
      const dy = pos.y - dragState.startPos.y;
      setLassos(lassos.map(l =>
        l.id === dragState.lassoId
          ? { ...l, points: dragState.startLasso!.points.map(p => ({ x: p.x + dx, y: p.y + dy })) }
          : l
      ));
      return;
    }

    if (mode === 'rect' || mode === 'select') {
      if (dragState && dragState.rectId) {
        const dx = pos.x - dragState.startPos.x;
        const dy = pos.y - dragState.startPos.y;
        
        setRects(rects.map(r => {
          if (r.id === dragState.rectId) {
            let { x, y, w, h } = dragState.startRect!;
            if (dragState.handle === 'move') { x += dx; y += dy; }
            else {
              if (dragState.handle.includes('l')) { const newX = Math.min(x + w - 10, x + dx); w = x + w - newX; x = newX; }
              if (dragState.handle.includes('r')) w = Math.max(10, w + dx);
              if (dragState.handle.includes('t')) { const newY = Math.min(y + h - 10, y + dy); h = y + h - newY; y = newY; }
              if (dragState.handle.includes('b')) h = Math.max(10, h + dy);
            }
            return { ...r, x, y, w, h };
          }
          return r;
        }));
      } else if (!isDrawing && mode === 'rect') {
        const hovered = getHandleAtPos(pos, touchHit);
        if (hovered?.rectId !== hoverState?.rectId || hovered?.handle !== hoverState?.handle) {
          setHoverState(hovered);
        }
      }
    } 
    
    if ((mode === 'text' || mode === 'select') && dragState && dragState.textId) {
       const dx = pos.x - dragState.startPos.x;
       const dy = pos.y - dragState.startPos.y;
       setTexts(texts.map(t => {
         if (t.id === dragState.textId) {
           return { ...t, x: dragState.startText!.x + dx, y: dragState.startText!.y + dy };
         }
         return t;
       }));
    }
    
    if (mode === 'guide' || mode === 'select') {
      if (draggingGuideId) {
        setGuides(guides.map(g => g.id === draggingGuideId ? { ...g, pos: g.type === 'h' ? pos.y : pos.x } : g));
      } else {
        const hovered = findHoveredGuide(pos, touchHit);
        setHoverGuideId(hovered ? hovered.id : null);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (isSlicing && mode === 'slice') {
      setIsSlicing(false);
      const pts = [...slicePoints];
      setSlicePoints([]);
      if (pts.length >= 2) {
        performLassoSlice(pts);
      }
      return;
    }
    if (isDrawingLasso && mode === 'lasso') {
      setIsDrawingLasso(false);
      if (currentLassoPoints.length >= 3) {
        const bounds = getLassoBounds(currentLassoPoints);
        if (bounds.w > 10 && bounds.h > 10) {
          const newId = Date.now().toString();
          const newLasso: LassoRegion = { id: newId, points: currentLassoPoints };
          pushHistory(rects, guides, texts, [...lassos, newLasso]);
          setSelectedItem({ id: newId, type: 'lasso' });
        }
      }
      setCurrentLassoPoints([]);
      return;
    }
    if (isDrawing && mode === 'rect') {
      setIsDrawing(false);
      const x = Math.min(startPos.x, currentMousePos.x);
      const y = Math.min(startPos.y, currentMousePos.y);
      const w = Math.abs(currentMousePos.x - startPos.x);
      const h = Math.abs(currentMousePos.y - startPos.y);
      if (w > 10 && h > 10) {
        const newId = Date.now().toString();
        pushHistory([...rects, { id: newId, x, y, w, h }], guides, texts, lassos);
        setSelectedItem({ id: newId, type: 'rect' });
      }
    } else if (dragState) {
      setDragState(null);
      pushHistory(rects, guides, texts, lassos);
    } else if (draggingGuideId && mode === 'guide') {
      setDraggingGuideId(null);
      pushHistory(rects, guides, texts, lassos);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (mode === 'rect' || mode === 'select') {
      const pos = getMousePos(e);
      const rect = rects.find(r => pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h);
      if (rect) {
        setRenamingRectId(rect.id);
        setSelectedItem({ id: rect.id, type: 'rect' });
      }
    }
  };

  const getHandleAtPos = (pos: { x: number, y: number }, isTouch = false): HoverState | null => {
    const handleSize = (isTouch ? 22 : 10) / scale;
    const threshold = handleSize;
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      const handles = [
        { handle: 'tl', x: r.x, y: r.y }, { handle: 't', x: r.x + r.w / 2, y: r.y }, { handle: 'tr', x: r.x + r.w, y: r.y },
        { handle: 'r', x: r.x + r.w, y: r.y + r.h / 2 }, { handle: 'br', x: r.x + r.w, y: r.y + r.h }, { handle: 'b', x: r.x + r.w / 2, y: r.y + r.h },
        { handle: 'bl', x: r.x, y: r.y + r.h }, { handle: 'l', x: r.x, y: r.y + r.h / 2 },
      ];
      for (let h of handles) {
        if (Math.abs(pos.x - h.x) <= threshold && Math.abs(pos.y - h.y) <= threshold) return { rectId: r.id, handle: h.handle as HandleType };
      }
      if (pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h) return { rectId: r.id, handle: 'move' };
    }
    return null;
  };

  const findHoveredGuide = (pos: { x: number, y: number }, isTouch = false) => {
    const threshold = (isTouch ? 22 : 10) / scale;
    for (let g of guides) {
      if (g.type === 'v' && Math.abs(g.pos - pos.x) < threshold) return g;
      if (g.type === 'h' && Math.abs(g.pos - pos.y) < threshold) return g;
    }
    return null;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setRects([]);
      setLassos([]);
      setHasAutoCaptured(false);
      setGuides([]);
      setTexts([]);
      setSelectedItem(null);
      setHistory([{ rects: [], guides: [], texts: [], lassos: [] }]);
      setHistoryIndex(0);
      setActiveTextId(null);
      setScale(1);
      setPanOffset({x:0, y:0});
      setPageCache({});
      
      if (file.type === 'application/pdf') {
        setIsPdf(true);
        setImageSrc(null);
        try {
          const arrayBuffer = await file.arrayBuffer();
          const doc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
          setPdfDoc(doc);
          setPdfPageNum(1);
          setCachedPdfPageNum(-1);
          
          if (onFileLoaded) {
            onFileLoaded(file.name);
          }
        } catch (err) {
          console.error("Error loading PDF", err);
          alert("Error loading PDF");
        }
      } else if (file.type.startsWith('image/')) {
        const url = URL.createObjectURL(file);
        setImageSrc(url);
        setIsPdf(false);
        setPdfDoc(null);
        
        if (onFileLoaded) {
          onFileLoaded(file.name);
        }
      }
    }
  };

  const triggerSliceAnimation = (points: { x: number; y: number }[]) => {
    const start = performance.now();
    const duration = 420;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setSliceEffect({ points, progress });
      if (progress < 1) requestAnimationFrame(step);
      else setSliceEffect(null);
    };
    requestAnimationFrame(step);
  };

  const splitMaskByStroke = (
    baseId: string,
    baseName: string | undefined,
    bx: number,
    by: number,
    mw: number,
    mh: number,
    srcMask: Uint8Array,
    strokePts: { x: number; y: number }[]
  ): LassoRegion[] | null => {
    const total = mw * mh;
    const barrier = new Uint8Array(total);
    let touched = false;

    // 1. Mark a 1px continuous barrier along the drawn stroke (no padding/margin)
    for (let s = 0; s < strokePts.length - 1; s++) {
      const p0 = strokePts[s];
      const p1 = strokePts[s + 1];
      const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const steps = Math.max(1, Math.ceil(segLen * 2.5));

      for (let t = 0; t <= steps; t++) {
        const frac = t / steps;
        const cx = p0.x + (p1.x - p0.x) * frac - bx;
        const cy = p0.y + (p1.y - p0.y) * frac - by;
        const px = Math.round(cx);
        const py = Math.round(cy);

        // Mark pixel + 1 cardinal neighbor if needed so 4-connected BFS cannot leak diagonally
        const coords = [
          [px, py],
          [Math.floor(cx), Math.floor(cy)],
          [Math.ceil(cx), Math.floor(cy)]
        ];
        for (const [qx, qy] of coords) {
          if (qx >= 0 && qx < mw && qy >= 0 && qy < mh) {
            const idx = qy * mw + qx;
            if (srcMask[idx] !== 0) touched = true;
            barrier[idx] = 1;
          }
        }
      }
    }

    if (!touched) return null;

    // 2. Label connected components separated by the 1px barrier (4-connected so 1px line is watertight)
    const compId = new Int32Array(total);
    const queue = new Int32Array(total);
    let numComps = 0;

    for (let i = 0; i < total; i++) {
      if (srcMask[i] === 0 || barrier[i] !== 0 || compId[i] !== 0) continue;
      numComps++;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      compId[i] = numComps;

      while (head < tail) {
        const cur = queue[head++];
        const px = cur % mw;
        const py = (cur - px) / mw;
        if (px > 0) {
          const n = cur - 1;
          if (srcMask[n] !== 0 && barrier[n] === 0 && compId[n] === 0) { compId[n] = numComps; queue[tail++] = n; }
        }
        if (px + 1 < mw) {
          const n = cur + 1;
          if (srcMask[n] !== 0 && barrier[n] === 0 && compId[n] === 0) { compId[n] = numComps; queue[tail++] = n; }
        }
        if (py > 0) {
          const n = cur - mw;
          if (srcMask[n] !== 0 && barrier[n] === 0 && compId[n] === 0) { compId[n] = numComps; queue[tail++] = n; }
        }
        if (py + 1 < mh) {
          const n = cur + mw;
          if (srcMask[n] !== 0 && barrier[n] === 0 && compId[n] === 0) { compId[n] = numComps; queue[tail++] = n; }
        }
      }
    }

    if (numComps < 2) return null;

    // 3. Zero-loss restoration: assign every barrier pixel back to its adjacent component (no pixels lost!)
    let qHead = 0;
    let qTail = 0;
    for (let i = 0; i < total; i++) {
      if (compId[i] > 0) queue[qTail++] = i;
    }
    while (qHead < qTail) {
      const cur = queue[qHead++];
      const id = compId[cur];
      const px = cur % mw;
      const py = (cur - px) / mw;
      if (px > 0) {
        const n = cur - 1;
        if (srcMask[n] !== 0 && compId[n] === 0) { compId[n] = id; queue[qTail++] = n; }
      }
      if (px + 1 < mw) {
        const n = cur + 1;
        if (srcMask[n] !== 0 && compId[n] === 0) { compId[n] = id; queue[qTail++] = n; }
      }
      if (py > 0) {
        const n = cur - mw;
        if (srcMask[n] !== 0 && compId[n] === 0) { compId[n] = id; queue[qTail++] = n; }
      }
      if (py + 1 < mh) {
        const n = cur + mw;
        if (srcMask[n] !== 0 && compId[n] === 0) { compId[n] = id; queue[qTail++] = n; }
      }
    }

    // 4. Collect bounding boxes & pixel lists per component
    const parts: { minX: number; minY: number; maxX: number; maxY: number; indices: number[] }[] = [];
    const partMap = new Map<number, { minX: number; minY: number; maxX: number; maxY: number; indices: number[] }>();
    for (let i = 0; i < total; i++) {
      const id = compId[i];
      if (id <= 0) continue;
      const px = i % mw;
      const py = (i - px) / mw;
      let p = partMap.get(id);
      if (!p) {
        p = { minX: px, minY: py, maxX: px, maxY: py, indices: [] };
        partMap.set(id, p);
      }
      p.indices.push(i);
      if (px < p.minX) p.minX = px;
      if (px > p.maxX) p.maxX = px;
      if (py < p.minY) p.minY = py;
      if (py > p.maxY) p.maxY = py;
    }

    for (const p of partMap.values()) {
      if (p.indices.length >= 16) parts.push(p);
    }

    if (parts.length < 2) return null;

    // Sort left-to-right, top-to-bottom
    parts.sort((a, b) => (Math.abs(a.minY - b.minY) > 24 ? a.minY - b.minY : a.minX - b.minX));

    const results: LassoRegion[] = [];
    const stamp = Date.now();
    parts.forEach((part, idx) => {
      const rw = part.maxX - part.minX + 1;
      const rh = part.maxY - part.minY + 1;
      const cropped = new Uint8Array(rw * rh);
      for (const cur of part.indices) {
        const px = cur % mw - part.minX;
        const py = ((cur - (cur % mw)) / mw) - part.minY;
        cropped[py * rw + px] = 1;
      }
      const pts = traceContour(cropped, rw, rh, bx + part.minX, by + part.minY);
      if (pts.length >= 3) {
        const suffix = String.fromCharCode(65 + idx);
        results.push({
          id: `${baseId}-${suffix}-${stamp}-${idx}`,
          points: pts,
          pixelMask: { w: rw, h: rh, mask: cropped },
          name: baseName ? `${baseName} (${suffix})` : undefined
        });
      }
    });

    return results.length >= 2 ? results : null;
  };

  const rasterizePolygonMask = (poly: { x: number; y: number }[], bx: number, by: number, bw: number, bh: number) => {
    const mw = Math.max(1, Math.ceil(bw));
    const mh = Math.max(1, Math.ceil(bh));
    const mask = new Uint8Array(mw * mh);
    for (let py = 0; py < mh; py++) {
      const wy = by + py;
      for (let px = 0; px < mw; px++) {
        if (isPointInPolygon({ x: bx + px, y: wy }, poly)) {
          mask[py * mw + px] = 1;
        }
      }
    }
    return { mw, mh, mask };
  };

  const performLassoSlice = (strokePts: { x: number; y: number }[]) => {
    const rawBounds = getLassoBounds(strokePts);
    const sliceBounds = {
      x: rawBounds.x - 1,
      y: rawBounds.y - 1,
      w: rawBounds.w + 2,
      h: rawBounds.h + 2
    };
    let changed = false;
    const nextLassos: LassoRegion[] = [];
    const nextRects: Rect[] = [];

    lassos.forEach((l) => {
      if (l.points.length < 3) { nextLassos.push(l); return; }
      const b = getLassoBounds(l.points);
      if (
        b.x + b.w < sliceBounds.x ||
        b.x > sliceBounds.x + sliceBounds.w ||
        b.y + b.h < sliceBounds.y ||
        b.y > sliceBounds.y + sliceBounds.h
      ) {
        nextLassos.push(l);
        return;
      }

      if (l.pixelMask) {
        const res = splitMaskByStroke(l.id, l.name, b.x, b.y, l.pixelMask.w, l.pixelMask.h, l.pixelMask.mask, strokePts);
        if (res) {
          nextLassos.push(...res);
          changed = true;
        } else {
          nextLassos.push(l);
        }
      } else {
        const { mw, mh, mask } = rasterizePolygonMask(l.points, b.x, b.y, b.w, b.h);
        const res = splitMaskByStroke(l.id, l.name, b.x, b.y, mw, mh, mask, strokePts);
        if (res) {
          nextLassos.push(...res);
          changed = true;
        } else {
          nextLassos.push(l);
        }
      }
    });

    rects.forEach((r) => {
      if (
        r.x + r.w < sliceBounds.x ||
        r.x > sliceBounds.x + sliceBounds.w ||
        r.y + r.h < sliceBounds.y ||
        r.y > sliceBounds.y + sliceBounds.h
      ) {
        nextRects.push(r);
        return;
      }
      const mw = Math.max(1, Math.ceil(r.w));
      const mh = Math.max(1, Math.ceil(r.h));
      const mask = new Uint8Array(mw * mh).fill(1);
      const res = splitMaskByStroke(r.id, r.name, r.x, r.y, mw, mh, mask, strokePts);
      if (res) {
        nextLassos.push(...res);
        changed = true;
      } else {
        nextRects.push(r);
      }
    });

    triggerSliceAnimation(strokePts);
    if (changed) {
      pushHistory(nextRects, guides, texts, nextLassos);
      setSelectedItem(null);
    }
  };

  const generateGrid = () => {
    if (!imageObj) return;
    const newGuides: Guide[] = [];
    const colWidth = imageObj.width / gridCols;
    for (let i = 1; i < gridCols; i++) newGuides.push({ id: `v-${i}-${Date.now()}`, type: 'v', pos: i * colWidth });
    const rowHeight = imageObj.height / gridRows;
    for (let i = 1; i < gridRows; i++) newGuides.push({ id: `h-${i}-${Date.now()}`, type: 'h', pos: i * rowHeight });
    pushHistory(rects, newGuides, texts, lassos);
  };

  const traceContour = (mask: Uint8Array, bw: number, bh: number, offsetX: number, offsetY: number): { x: number; y: number }[] => {
    // Moore-Neighbor boundary tracing on binary mask (bw x bh)
    let startX = -1;
    let startY = -1;
    for (let y = 0; y < bh && startX === -1; y++) {
      for (let x = 0; x < bw; x++) {
        if (mask[y * bw + x] > 0) {
          startX = x;
          startY = y;
          break;
        }
      }
    }
    if (startX === -1) return [];

    // 8-neighbors clockwise starting from West: W, NW, N, NE, E, SE, S, SW
    const dirs = [
      [-1, 0], [-1, -1], [0, -1], [1, -1],
      [1, 0], [1, 1], [0, 1], [-1, 1]
    ];
    const rawPts: { x: number; y: number }[] = [{ x: startX, y: startY }];
    let cx = startX;
    let cy = startY;
    let backDir = 0; // came from West
    const maxSteps = bw * bh * 4 + 16;

    for (let step = 0; step < maxSteps; step++) {
      let found = false;
      for (let i = 0; i < 8; i++) {
        const d = (backDir + i) % 8;
        const nx = cx + dirs[d][0];
        const ny = cy + dirs[d][1];
        if (nx >= 0 && nx < bw && ny >= 0 && ny < bh && mask[ny * bw + nx] > 0) {
          if (nx === startX && ny === startY && rawPts.length > 2) {
            found = true;
            cx = nx;
            cy = ny;
            break;
          }
          rawPts.push({ x: nx, y: ny });
          backDir = (d + 5) % 8;
          cx = nx;
          cy = ny;
          found = true;
          break;
        }
      }
      if (!found || (cx === startX && cy === startY)) break;
    }

    // Subsample to keep polygon smooth and fast
    if (rawPts.length <= 4) {
      return [
        { x: offsetX, y: offsetY },
        { x: offsetX + bw, y: offsetY },
        { x: offsetX + bw, y: offsetY + bh },
        { x: offsetX, y: offsetY + bh }
      ];
    }
    const simplified: { x: number; y: number }[] = [];
    const minDist = Math.max(2, Math.min(6, Math.max(bw, bh) / 80));
    let last = rawPts[0];
    simplified.push({ x: offsetX + last.x, y: offsetY + last.y });
    for (let i = 1; i < rawPts.length; i++) {
      const pt = rawPts[i];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= minDist) {
        simplified.push({ x: offsetX + pt.x, y: offsetY + pt.y });
        last = pt;
      }
    }
    return simplified.length >= 3 ? simplified : [
      { x: offsetX, y: offsetY },
      { x: offsetX + bw, y: offsetY },
      { x: offsetX + bw, y: offsetY + bh },
      { x: offsetX, y: offsetY + bh }
    ];
  };

  const autoCaptureElements = (replaceAuto = false) => {
    if (!imageObj) return;
    const w = imageObj.width;
    const h = imageObj.height;
    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(imageObj, 0, 0);

    const imgData = ctx.getImageData(0, 0, w, h).data;
    const total = w * h;
    const alphaThreshold = Math.min(250, Math.max(1, autoCaptureAlpha));
    const minSize = Math.max(1, autoCaptureMinSize);
    const splitGap = Math.max(0, autoCaptureSplitGap);

    const opaque = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (imgData[i * 4 + 3] > alphaThreshold) opaque[i] = 1;
    }

    // 1. Compute Manhattan distance transform from transparent pixels to sever thin bridges
    const dist = new Uint16Array(total);
    const INF = 65535;
    for (let i = 0; i < total; i++) dist[i] = opaque[i] ? INF : 0;

    if (splitGap > 0) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (dist[i] === 0) continue;
          if (x > 0 && dist[i - 1] + 1 < dist[i]) dist[i] = dist[i - 1] + 1;
          if (y > 0 && dist[i - w] + 1 < dist[i]) dist[i] = dist[i - w] + 1;
        }
      }
      for (let y = h - 1; y >= 0; y--) {
        for (let x = w - 1; x >= 0; x--) {
          const i = y * w + x;
          if (dist[i] === 0) continue;
          if (x + 1 < w && dist[i + 1] + 1 < dist[i]) dist[i] = dist[i + 1] + 1;
          if (y + 1 < h && dist[i + w] + 1 < dist[i]) dist[i] = dist[i + w] + 1;
        }
      }
    }

    // 2. Label core islands (pixels with dist > splitGap)
    const compId = new Int32Array(total);
    const queue = new Int32Array(total);
    let numComps = 0;

    for (let i = 0; i < total; i++) {
      if (opaque[i] && dist[i] > splitGap && compId[i] === 0) {
        numComps++;
        let head = 0;
        let tail = 0;
        queue[tail++] = i;
        compId[i] = numComps;
        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % w;
          const cy = (cur - cx) / w;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 0 || nx >= w) continue;
              const nIdx = ny * w + nx;
              if (opaque[nIdx] && dist[nIdx] > splitGap && compId[nIdx] === 0) {
                compId[nIdx] = numComps;
                queue[tail++] = nIdx;
              }
            }
          }
        }
      }
    }

    // 3. Multi-source BFS: expand core labels back to all remaining opaque pixels
    let qHead = 0;
    let qTail = 0;
    for (let i = 0; i < total; i++) {
      if (compId[i] > 0) queue[qTail++] = i;
    }
    while (qHead < qTail) {
      const cur = queue[qHead++];
      const id = compId[cur];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          if (opaque[nIdx] && compId[nIdx] === 0) {
            compId[nIdx] = id;
            queue[qTail++] = nIdx;
          }
        }
      }
    }

    // 3b. Rescue small isolated elements that were thinner than splitGap (e.g. tiny snowflakes)
    for (let i = 0; i < total; i++) {
      if (opaque[i] && compId[i] === 0) {
        numComps++;
        let head = 0;
        let tail = 0;
        queue[tail++] = i;
        compId[i] = numComps;
        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % w;
          const cy = (cur - cx) / w;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 0 || nx >= w) continue;
              const nIdx = ny * w + nx;
              if (opaque[nIdx] && compId[nIdx] === 0) {
                compId[nIdx] = numComps;
                queue[tail++] = nIdx;
              }
            }
          }
        }
      }
    }

    if (numComps === 0) {
      alert('No separated elements found. Try lowering Alpha Cutoff or ensuring transparent spacing.');
      return;
    }

    // 4. Compute bounding boxes for each component
    const minXs = new Int32Array(numComps + 1).fill(w);
    const minYs = new Int32Array(numComps + 1).fill(h);
    const maxXs = new Int32Array(numComps + 1).fill(-1);
    const maxYs = new Int32Array(numComps + 1).fill(-1);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const id = compId[y * w + x];
        if (id > 0) {
          if (x < minXs[id]) minXs[id] = x;
          if (x > maxXs[id]) maxXs[id] = x;
          if (y < minYs[id]) minYs[id] = y;
          if (y > maxYs[id]) maxYs[id] = y;
        }
      }
    }

    // 5. Build pixel-masked LassoRegions
    const detected: (LassoRegion & { sortX: number; sortY: number })[] = [];
    const baseTime = Date.now();

    for (let id = 1; id <= numComps; id++) {
      const bw = maxXs[id] - minXs[id] + 1;
      const bh = maxYs[id] - minYs[id] + 1;
      if (bw < minSize || bh < minSize) continue;

      // Include 1px anti-aliased edge halo (alpha > 5) where not owned by another component
      const rx = Math.max(0, minXs[id] - 1);
      const ry = Math.max(0, minYs[id] - 1);
      const rMaxX = Math.min(w - 1, maxXs[id] + 1);
      const rMaxY = Math.min(h - 1, maxYs[id] + 1);
      const rw = rMaxX - rx + 1;
      const rh = rMaxY - ry + 1;

      const mask = new Uint8Array(rw * rh);
      for (let py = 0; py < rh; py++) {
        const iy = ry + py;
        for (let px = 0; px < rw; px++) {
          const ix = rx + px;
          const idx = iy * w + ix;
          if (compId[idx] === id) {
            mask[py * rw + px] = 1;
          } else if (compId[idx] === 0 && imgData[idx * 4 + 3] > 5) {
            // Check 4-neighbors for ownership
            if (
              (ix > 0 && compId[idx - 1] === id) ||
              (ix + 1 < w && compId[idx + 1] === id) ||
              (iy > 0 && compId[idx - w] === id) ||
              (iy + 1 < h && compId[idx + w] === id)
            ) {
              mask[py * rw + px] = 1;
            }
          }
        }
      }

      const points = traceContour(mask, rw, rh, rx, ry);
      detected.push({
        id: `auto-${baseTime}-${id}`,
        points,
        pixelMask: { w: rw, h: rh, mask },
        sortX: rx,
        sortY: ry
      });
    }

    if (detected.length === 0) {
      alert('No elements met the minimum size. Try lowering Min Size or Alpha Cutoff.');
      return;
    }

    detected.sort((a, b) => {
      if (Math.abs(a.sortY - b.sortY) > 24) return a.sortY - b.sortY;
      return a.sortX - b.sortX;
    });

    const newLassos: LassoRegion[] = detected.map((d, idx) => ({
      id: d.id,
      points: d.points,
      pixelMask: d.pixelMask,
      name: `Element ${idx + 1}`
    }));

    const baseLassos = replaceAuto ? lassos.filter(l => !l.id.startsWith('auto-')) : lassos;
    if (replaceAuto) {
      setLassos([...baseLassos, ...newLassos]);
    } else {
      pushHistory(rects, guides, texts, [...baseLassos, ...newLassos]);
      setMode('select');
    }
    setHasAutoCaptured(true);
    setSelectedItem({ id: newLassos[0].id, type: 'lasso' });
  };

  useEffect(() => {
    if (!hasAutoCaptured || !imageObj) return;
    const timer = setTimeout(() => {
      autoCaptureElements(true);
    }, 90);
    return () => clearTimeout(timer);
    // eslint-disable-next-line
  }, [autoCaptureSplitGap, autoCaptureAlpha, autoCaptureMinSize]);

  const detectDeviceOS = () => {
    const ua = navigator.userAgent || '';
    const platform = (navigator as any).userAgentData?.platform || navigator.platform || '';
    let os: 'Windows' | 'macOS' | 'iOS' | 'Android' | 'Linux' = 'Linux';
    let isMobile = false;

    if (/android/i.test(ua)) {
      os = 'Android';
      isMobile = true;
    } else if (/iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      os = 'iOS';
      isMobile = true;
    } else if (/Win/i.test(platform) || /Windows/i.test(ua)) {
      os = 'Windows';
    } else if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) {
      os = 'macOS';
    }

    const supportsFolderPicker = 'showDirectoryPicker' in window && !isMobile;
    return { os, isMobile, supportsFolderPicker };
  };

  const getExportSections = () => {
    if (!imageObj) return [];
    const sections: (Rect & { lassoPoints?: { x: number; y: number }[]; pixelMask?: { w: number; h: number; mask: Uint8Array } })[] = [];
    if (mode === 'guide' || (rects.length === 0 && lassos.length === 0 && guides.length > 0)) {
      const vGuides = [0, ...guides.filter(g => g.type === 'v').map(g => g.pos).sort((a,b)=>a-b), imageObj.width];
      const hGuides = [0, ...guides.filter(g => g.type === 'h').map(g => g.pos).sort((a,b)=>a-b), imageObj.height];
      for (let i = 0; i < hGuides.length - 1; i++) {
        for (let j = 0; j < vGuides.length - 1; j++) {
          sections.push({ id: `grid-${i}-${j}`, x: vGuides[j], y: hGuides[i], w: vGuides[j+1] - vGuides[j], h: hGuides[i+1] - hGuides[i] });
        }
      }
    } else {
      sections.push(...rects);
      lassos.forEach((l, idx) => {
        if (l.points.length >= 3) {
          const b = getLassoBounds(l.points);
          sections.push({
            id: l.id,
            x: b.x,
            y: b.y,
            w: b.w,
            h: b.h,
            name: l.name || `Lasso ${idx + 1}`,
            lassoPoints: l.points,
            pixelMask: l.pixelMask
          });
        }
      });
    }
    return sections;
  };

  const saveSections = () => {
    if (!imageObj) return;
    const sections = getExportSections();
    if (sections.length === 0) {
      setExportErrorMsg('No crop regions or guides found to export.');
      setExportStatus('error');
      setIsExportModalOpen(true);
      return;
    }
    setExportErrorMsg('');
    setExportStatus('idle');
    setExportProgress({ current: 0, total: sections.length, fileName: '' });
    setIsExportModalOpen(true);
  };

  const executeExport = async (useFolderPicker: boolean) => {
    if (!imageObj) return;
    const sections = getExportSections();
    if (sections.length === 0) return;

    try {
      // @ts-ignore
      const dirHandle = useFolderPicker && 'showDirectoryPicker' in window ? await window.showDirectoryPicker({ mode: 'readwrite' }) : null;

      setExportStatus('exporting');
      setExportProgress({ current: 0, total: sections.length, fileName: 'Preparing...' });

      const saveBlob = async (blob: Blob, fileName: string) => {
        if (dirHandle) {
          const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(blob);
          await writable.close();
        } else {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          await new Promise(r => setTimeout(r, 140));
        }
      };
      
      let sourceImage = imageObj;
      let exportMultiplier = 1;
      
      if (exportMode === 'max' && isPdf && pdfDoc) {
        // True High-Res export rendering at scale 5.0
        const page = await pdfDoc.getPage(pdfPageNum);
        const viewport = page.getViewport({ scale: 5.0 });
        const tmpCanvas = document.createElement('canvas');
        tmpCanvas.width = viewport.width;
        tmpCanvas.height = viewport.height;
        const ctx = tmpCanvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport }).promise;
          const img = new Image();
          img.src = tmpCanvas.toDataURL('image/png');
          await new Promise(r => img.onload = r);
          sourceImage = img;
          exportMultiplier = viewport.width / imageObj.width;
        }
      }

      const hiddenCanvas = document.createElement('canvas');
      const hCtx = hiddenCanvas.getContext('2d');
      if (!hCtx) return;

      let saved = 0;
      for (let i = 0; i < sections.length; i++) {
        const s = sections[i];
        if (s.w <= 0 || s.h <= 0) continue;
        
        const sx = s.x * exportMultiplier;
        const sy = s.y * exportMultiplier;
        const sw = s.w * exportMultiplier;
        const sh = s.h * exportMultiplier;

        hiddenCanvas.width = sw;
        hiddenCanvas.height = sh;
        hCtx.clearRect(0, 0, sw, sh);
        if (s.pixelMask) {
          hCtx.drawImage(sourceImage, sx, sy, sw, sh, 0, 0, sw, sh);
          const outImg = hCtx.getImageData(0, 0, Math.round(sw), Math.round(sh));
          const outData = outImg.data;
          const mw = s.pixelMask.w;
          const mh = s.pixelMask.h;
          const mask = s.pixelMask.mask;
          const outW = outImg.width;
          const outH = outImg.height;
          for (let py = 0; py < outH; py++) {
            const my = Math.min(mh - 1, Math.floor((py / outH) * mh));
            for (let px = 0; px < outW; px++) {
              const mx = Math.min(mw - 1, Math.floor((px / outW) * mw));
              if (mask[my * mw + mx] === 0) {
                outData[(py * outW + px) * 4 + 3] = 0;
              }
            }
          }
          hCtx.putImageData(outImg, 0, 0);
        } else {
          hCtx.save();
          if (s.lassoPoints && s.lassoPoints.length >= 3) {
            hCtx.beginPath();
            hCtx.moveTo((s.lassoPoints[0].x - s.x) * exportMultiplier, (s.lassoPoints[0].y - s.y) * exportMultiplier);
            for (let p = 1; p < s.lassoPoints.length; p++) {
              hCtx.lineTo((s.lassoPoints[p].x - s.x) * exportMultiplier, (s.lassoPoints[p].y - s.y) * exportMultiplier);
            }
            hCtx.closePath();
            hCtx.clip();
          }
          hCtx.drawImage(sourceImage, sx, sy, sw, sh, 0, 0, sw, sh);
          hCtx.restore();
        }
        
        texts.forEach(t => {
           if (t.x >= s.x && t.x <= s.x + s.w && t.y >= s.y && t.y <= s.y + s.h) {
              const relX = (t.x - s.x) * exportMultiplier;
              const relY = (t.y - s.y) * exportMultiplier;
              
              const fontSize = (t.fontSize || 24) * exportMultiplier;
              const fontFam = t.fontFamily || 'Inter';
              hCtx.font = `bold ${fontSize}px ${fontFam}, sans-serif`;
              hCtx.textBaseline = 'top';
              const textWidth = hCtx.measureText(t.text).width;
              
              hCtx.fillStyle = t.bgColor || '#D4FF00';
              const padX = fontSize / 2;
              const padY = fontSize / 3;
              
              hCtx.beginPath();
              hCtx.roundRect(relX - padX, relY - padY, textWidth + padX * 2, (fontSize * 1.3) + padY * 2, 8 * exportMultiplier);
              hCtx.fill();
              hCtx.fillStyle = t.textColor || '#000000';
              hCtx.fillText(t.text, relX, relY);
           }
        });
        
        if (exportFormat === 'png') {
          const blob = await new Promise<Blob | null>(res => hiddenCanvas.toBlob(res, 'image/png'));
          if (blob) {
            const fileName = s.name ? `${s.name}.png` : `${i+1}.png`;
            setExportProgress({ current: saved + 1, total: sections.length, fileName });
            await saveBlob(blob, fileName);
            saved++;
          }
        } else if (exportFormat === 'ico') {
          const icoCanvas = document.createElement('canvas');
          icoCanvas.width = icoSize;
          icoCanvas.height = icoSize;
          const iCtx = icoCanvas.getContext('2d');
          if (iCtx) {
            const sc = Math.min(icoSize / sw, icoSize / sh);
            const w = sw * sc;
            const h = sh * sc;
            const x = (icoSize - w) / 2;
            const y = (icoSize - h) / 2;
            iCtx.drawImage(hiddenCanvas, 0, 0, sw, sh, x, y, w, h);
            
            const blob = await new Promise<Blob | null>(res => icoCanvas.toBlob(res, 'image/png'));
            if (blob) {
              const buffer = await blob.arrayBuffer();
              const icoBuffer = new ArrayBuffer(22 + buffer.byteLength);
              const view = new DataView(icoBuffer);
              view.setUint16(0, 0, true);
              view.setUint16(2, 1, true);
              view.setUint16(4, 1, true);
              const sizeByte = icoSize >= 256 ? 0 : icoSize;
              view.setUint8(6, sizeByte);
              view.setUint8(7, sizeByte);
              view.setUint8(8, 0);
              view.setUint8(9, 0);
              view.setUint16(10, 1, true);
              view.setUint16(12, 32, true);
              view.setUint32(14, buffer.byteLength, true);
              view.setUint32(18, 22, true);
              const u8 = new Uint8Array(icoBuffer);
              u8.set(new Uint8Array(buffer), 22);
              
              const finalBlob = new Blob([icoBuffer], { type: 'image/x-icon' });
              const fileName = s.name ? `${s.name}.ico` : `${i+1}.ico`;
              setExportProgress({ current: saved + 1, total: sections.length, fileName });
              await saveBlob(finalBlob, fileName);
              saved++;
            }
          }
        }
      }
      setExportProgress({ current: saved, total: sections.length, fileName: 'Complete' });
      setExportStatus('done');
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setExportStatus('idle');
      } else {
        setExportErrorMsg(err.message || 'Export failed.');
        setExportStatus('error');
      }
    }
  };

  const getCursor = () => {
    if (isSpaceDown || mode === 'pan') return isPanning ? 'grabbing' : 'grab';
    if (mode === 'text') return dragState ? 'move' : 'text';
    if (mode === 'select' || mode === 'rect') {
      if (dragState && dragState.handle !== 'text-move') {
        const h = dragState.handle;
        if (h === 'move') return 'move';
        if (h === 'tl' || h === 'br') return 'nwse-resize';
        if (h === 'tr' || h === 'bl') return 'nesw-resize';
        if (h === 't' || h === 'b') return 'ns-resize';
        if (h === 'l' || h === 'r') return 'ew-resize';
      }
      if (hoverState && mode === 'rect') {
        const h = hoverState.handle;
        if (h === 'move') return 'move';
        if (h === 'tl' || h === 'br') return 'nwse-resize';
        if (h === 'tr' || h === 'bl') return 'nesw-resize';
        if (h === 't' || h === 'b') return 'ns-resize';
        if (h === 'l' || h === 'r') return 'ew-resize';
      }
      return mode === 'select' ? 'default' : 'crosshair';
    }
    if (mode === 'lasso') return dragState ? 'move' : 'crosshair';
    if (mode === 'slice') return 'crosshair';
    if (draggingGuideId) return 'grabbing';
    if (hoverGuideId) return 'grab';
    return 'crosshair';
  };
  
  const selectedTextNode = selectedItem?.type === 'text' ? texts.find(t => t.id === selectedItem.id) : null;
  const selectedRectNode = selectedItem?.type === 'rect' ? rects.find(r => r.id === selectedItem.id) : null;
  const selectedLassoNode = selectedItem?.type === 'lasso' ? lassos.find(l => l.id === selectedItem.id) : null;

  return (
    <>
      {isBooting && (
        <div className={`boot-screen ${bootFade ? 'fade-out' : ''}`}>
          <Crop size={64} color="#D4FF00" strokeWidth={1.5} />
          <h1 style={{ fontSize: '2.5rem', fontWeight: 700, letterSpacing: '-0.05em' }}>Multi Cropper</h1>
        </div>
      )}
      
      <div className="app-container">
        <header className="header" style={{ 
          padding: '8px 24px', borderRadius: '24px', borderBottom: '1px solid rgba(255, 255, 255, 0.05)', background: 'rgba(255, 255, 255, 0.03)', backdropFilter: 'blur(20px)', zIndex: 1000, gap: '16px',
          opacity: isActive ? 1 : 0,
          pointerEvents: isActive ? 'auto' : 'none'
        }}>
          <div className="header-brand-row">
            <h1 className="header-title">Multi Cropper</h1>
            {tabsUI}
          </div>
          <motion.div layout className="header-actions">
            <motion.button 
              layout
              transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
              className="btn btn-dark btn-icon-only" 
              style={{ color: isFitToPage ? '#D4FF00' : '#fff' }}
              onClick={() => {
                setIsFitToPage(!isFitToPage);
                if (!isFitToPage && imageObj) animateToFit(imageObj.width, imageObj.height);
              }}
              title="Auto Fit to Page"
            >
              <Maximize size={18} />
            </motion.button>
            <motion.button 
              layout
              transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
              className="btn btn-dark btn-icon-only" 
              onClick={() => {
                if (isAboutOpen) closeAbout(); 
                else { setIsAboutOpen(true); setIsSidebarOpen(false); }
              }} 
              title="About & Shortcuts"
            >
              <Info size={18} />
            </motion.button>
            <motion.button 
              layout
              transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
              className="btn btn-dark btn-icon-only" 
              onClick={undo} 
              disabled={historyIndex <= 0} 
              title="Undo"
            >
              <Undo2 size={18} />
            </motion.button>
            <motion.button 
              layout
              transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
              className="btn btn-dark btn-icon-only" 
              onClick={redo} 
              disabled={historyIndex >= history.length - 1} 
              title="Redo"
            >
              <Redo2 size={18} />
            </motion.button>
            
            <AnimatePresence mode="popLayout">
              {(imageSrc || isPdf) && (
                <motion.button 
                  layout
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
                  className="btn btn-dark btn-icon-only" 
                  style={{ padding: '0', width: '46px', height: '46px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} 
                  onClick={() => fileInputRef.current?.click()} 
                  title="Change File"
                >
                  <RefreshCcw size={18} />
                </motion.button>
              )}
              {isPdf && pdfDoc && (
                <motion.div
                  layout
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
                  className="pdf-pager"
                >
                  <button 
                    className="btn btn-dark" 
                    onClick={() => triggerTransition('prev', pdfPageNum - 1)} 
                    disabled={pdfPageNum <= 1 || transitionState !== 'idle'}
                  >
                    Prev
                  </button>
                  <span style={{ fontSize: '1rem', fontWeight: 600, color: '#fff' }}>Page {pdfPageNum} of {pdfDoc.numPages}</span>
                  <button 
                    className="btn btn-dark" 
                    onClick={() => triggerTransition('next', pdfPageNum + 1)} 
                    disabled={pdfPageNum >= pdfDoc.numPages || transitionState !== 'idle'}
                  >
                    Next
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            
            <motion.button 
              layout
              transition={{ type: 'spring', bounce: 0.4, duration: 0.8 }}
              className="btn btn-dark btn-icon-only" 
              style={{ padding: '0', width: '46px', height: '46px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} 
              onClick={() => {
                if (isSidebarOpen) setIsSidebarOpen(false);
                else { setIsSidebarOpen(true); if (isAboutOpen) closeAbout(); }
              }}
            >
              {isSidebarOpen ? <PanelRightClose size={20} /> : <PanelRight size={20} />}
            </motion.button>
          </motion.div>
        </header>

        <div className="workspace" style={{
          opacity: isActive ? 1 : 0,
          pointerEvents: isActive ? 'auto' : 'none',
          transform: isActive ? 'scale(1) translateY(0)' : 'scale(0.98) translateY(10px)',
          transition: 'opacity 0.4s cubic-bezier(0.2, 0.8, 0.2, 1), transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)'
        }}>
          <main className="canvas-area" ref={containerRef}>
            {!imageSrc && !isPdf ? (
              <div className="upload-prompt">
                <Crop className="upload-icon" size={64} style={{ marginBottom: '16px' }} />
                <h2>Upload an image or PDF to start</h2>
                <button className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>Select File</button>
              </div>
            ) : (
              <div style={{ perspective: '1200px', width: '100%', height: '100%', position: 'absolute', inset: 0, overflow: 'hidden' }}>
                
                {[-2, -1, 0, 1, 2].map((offset) => {
                  const pNum = pdfPageNum + offset;
                  const cClass = getCarouselClass(offset);
                  const isCenter = offset === 0;

                  if (isCenter) {
                    return (
                      <div key={`center-layer`} className={`page-container ${noAnim ? 'no-transition' : ''} ${cClass}`}>
                        <div 
                          className="canvas-container" 
                          style={{ 
                            position: 'absolute', left: 0, top: 0,
                            transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${scale})`, 
                            transformOrigin: '0 0',
                            transition: isAnimatingFit ? 'transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)' : 'none'
                          }}
                        >
                          <canvas
                            ref={canvasRef}
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerCancel={handlePointerUp}
                            onDoubleClick={handleDoubleClick}
                            style={{ 
                              cursor: getCursor(),
                              visibility: (transitionState !== 'idle' && snapshotImg) ? 'hidden' : 'visible'
                            }}
                          />
                          {transitionState !== 'idle' && snapshotImg && (
                            <img src={snapshotImg} alt="transition" style={{ display: 'block', position: 'absolute', top: 0, left: 0 }} />
                          )}
                          
                          {/* Active Text Input overlay */}
                          {transitionState === 'idle' && activeTextId && texts.find(t => t.id === activeTextId) && (
                            (() => {
                              const t = texts.find(t => t.id === activeTextId)!;
                              const fontSize = t.fontSize || 24;
                              return (
                                <input
                                  autoFocus
                                  value={t.text}
                                  onChange={(e) => setTexts(texts.map(x => x.id === t.id ? { ...x, text: e.target.value } : x))}
                                  onBlur={() => pushHistory(rects, guides, texts)}
                                  style={{
                                    position: 'absolute',
                                    left: `${t.x}px`,
                                    top: `${t.y}px`,
                                    background: t.bgColor || '#D4FF00',
                                    color: t.textColor || '#000',
                                    border: 'none',
                                    outline: '2px solid #fff',
                                    borderRadius: '8px',
                                    padding: '8px 12px',
                                    fontSize: `${fontSize}px`,
                                    fontFamily: t.fontFamily || 'Inter',
                                    fontWeight: 'bold',
                                    pointerEvents: 'auto',
                                    transform: `translate(-12px, -8px)`
                                  }}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onMouseMove={(e) => e.stopPropagation()}
                                />
                              );
                            })()
                          )}

                          {/* Active Rect Rename overlay */}
                          {transitionState === 'idle' && renamingRectId && rects.find(r => r.id === renamingRectId) && (
                            (() => {
                              const r = rects.find(r => r.id === renamingRectId)!;
                              return (
                                <input
                                  autoFocus
                                  value={r.name || ''}
                                  placeholder={`Section ${rects.indexOf(r) + 1}`}
                                  onChange={(e) => setRects(rects.map(x => x.id === r.id ? { ...x, name: e.target.value } : x))}
                                  onBlur={() => { setRenamingRectId(null); pushHistory(rects, guides, texts); }}
                                  onKeyDown={(e) => { if(e.key === 'Enter') { setRenamingRectId(null); pushHistory(rects, guides, texts); } }}
                                  style={{
                                    position: 'absolute',
                                    left: `${r.x}px`,
                                    top: `${r.y - 32 / scale}px`,
                                    background: '#121212',
                                    color: '#fff',
                                    border: '1px solid #D4FF00',
                                    borderRadius: '4px',
                                    padding: '4px 8px',
                                    fontSize: `${16 / scale}px`,
                                    pointerEvents: 'auto'
                                  }}
                                  onMouseDown={(e) => e.stopPropagation()}
                                />
                              );
                            })()
                          )}
                        </div>
                      </div>
                    );
                  }

                  const imgSrc = pageCache[pNum];
                  return (
                    <div key={`layer-${offset}`} className={`page-container ${noAnim ? 'no-transition' : ''} ${cClass}`}>
                      {imgSrc && (
                        <div 
                          className="canvas-container" 
                          style={{ 
                            position: 'absolute', left: 0, top: 0,
                            transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${scale})`, 
                            transformOrigin: '0 0',
                            transition: isAnimatingFit ? 'transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)' : 'none'
                          }}
                        >
                          <img src={imgSrc} alt={`page`} style={{ display: 'block' }} />
                        </div>
                      )}
                    </div>
                  );
                })}

              </div>
            )}
            <input type="file" accept="image/*,application/pdf" ref={fileInputRef} onChange={handleFileChange} style={{ display: 'none' }} />
            {(imageSrc || isPdf) && imageObj && (
              <div className="canvas-zoom-controls">
                <button className="btn btn-dark" onClick={() => zoomBy(0.85)} title="Zoom Out">
                  <ZoomOut size={16} />
                </button>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#fff', minWidth: '42px', textAlign: 'center' }}>
                  {Math.round(scale * 100)}%
                </span>
                <button className="btn btn-dark" onClick={() => zoomBy(1.18)} title="Zoom In">
                  <ZoomIn size={16} />
                </button>
                <button className="btn btn-dark" onClick={() => animateToFit(imageObj.width, imageObj.height)} title="Fit to Screen">
                  Fit
                </button>
              </div>
            )}
          </main>

          <div className={`toolbar-wrapper ${!isAboutOpen ? 'collapsed' : ''}`}>
            <aside className="toolbar" style={{ padding: '24px' }}>
              <div className="tool-section" style={{ border: 'none', boxShadow: 'none', background: 'transparent', padding: '0' }}>
                <h3 style={{ marginBottom: '16px', color: '#fff', fontSize: '1.25rem' }}>About Multi Cropper</h3>
                <p style={{ marginBottom: '24px', color: 'rgba(255, 255, 255, 0.7)', fontSize: '0.9rem' }}>A sleek, powerful tool for cropping grids and regions from high-resolution images and PDFs.</p>
                
                <h3 style={{ marginBottom: '12px', fontSize: '1rem', color: '#fff' }}>Keyboard Shortcuts</h3>
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '8px', color: 'rgba(255, 255, 255, 0.7)', fontSize: '0.9rem' }}>
                  <li><strong>V</strong> : Select Tool</li>
                  <li><strong>R</strong> : Rectangle Tool</li>
                  <li><strong>L</strong> : Multi-Lasso Tool</li>
                  <li><strong>K</strong> : Slice Tool</li>
                  <li><strong>T</strong> : Text Tool</li>
                  <li><strong>Space</strong> : Pan Tool</li>
                  <li><strong>Ctrl + Z</strong> : Undo</li>
                  <li><strong>Ctrl + Y / Ctrl+Shift+Z</strong> : Redo</li>
                  <li><strong>Backspace / Delete</strong> : Delete Selected</li>
                  <li><strong>Arrows</strong> : Prev/Next PDF Page</li>
                </ul>

                <div style={{ marginTop: '32px', textAlign: 'center', color: '#fff', fontWeight: 'bold', fontSize: '0.9rem' }}>
                  made by YKD2741
                </div>
              </div>
            </aside>
            <button 
              className="btn btn-dark toolbar-close-btn" 
              onClick={() => setIsAboutOpen(false)}
              title="Close About"
            >
              <X size={20} />
            </button>
          </div>

          <div className={`toolbar-wrapper ${!isSidebarOpen ? 'collapsed' : ''}`}>
            <aside className="toolbar" style={{ position: 'relative' }}>

              <div className="tool-section">
                <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><MousePointer2 size={18} /> Tools</h3>
                <div className="mode-toggles">
                  <button className={`btn ${mode === 'select' ? 'active' : ''}`} onClick={() => setMode('select')} title="Select Tool (V)">
                    <MousePointer2 size={20} />
                  </button>
                  <button className={`btn ${mode === 'rect' ? 'active' : ''}`} onClick={() => setMode('rect')} title="Rectangle (R)">
                    <Square size={20} />
                  </button>
                  <button className={`btn ${mode === 'lasso' ? 'active' : ''}`} onClick={() => setMode('lasso')} title="Multi-Lasso (L)">
                    <Lasso size={20} />
                  </button>
                  <button className={`btn ${mode === 'slice' ? 'active' : ''}`} onClick={() => setMode('slice')} title="Slice Tool (K)">
                    <Scissors size={20} />
                  </button>
                  <button className={`btn ${mode === 'text' ? 'active' : ''}`} onClick={() => setMode('text')} title="Text Tool (T)">
                    <Type size={20} />
                  </button>
                  <button className={`btn ${mode === 'guide' ? 'active' : ''}`} onClick={() => setMode('guide')} title="Guides">
                    <Grid3X3 size={20} />
                  </button>
                  <button className={`btn ${mode === 'pan' ? 'active' : ''}`} onClick={() => setMode('pan')} title="Pan (Space)">
                    <Hand size={20} />
                  </button>
                </div>
                {mode === 'guide' && (
                  <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    <button
                      className={`btn ${guideOrientation === 'v' ? 'btn-primary' : 'btn-dark'}`}
                      style={{ flex: 1, height: '36px', fontSize: '0.85rem' }}
                      onClick={() => setGuideOrientation('v')}
                    >
                      Vertical
                    </button>
                    <button
                      className={`btn ${guideOrientation === 'h' ? 'btn-primary' : 'btn-dark'}`}
                      style={{ flex: 1, height: '36px', fontSize: '0.85rem' }}
                      onClick={() => setGuideOrientation('h')}
                    >
                      Horizontal
                    </button>
                  </div>
                )}
              </div>
              
              {selectedItem && (
                <div className="tool-section" style={{ background: 'rgba(0, 160, 255, 0.05)', borderColor: 'rgba(0, 160, 255, 0.2)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ color: '#00a0ff', margin: 0 }}>Properties</h3>
                    <button 
                      className="btn" 
                      style={{ background: 'transparent', padding: '4px', color: 'var(--color-danger)' }}
                      onClick={() => {
                        if (selectedItem.type === 'rect') pushHistory(rects.filter(r => r.id !== selectedItem.id), guides, texts, lassos);
                        else if (selectedItem.type === 'lasso') pushHistory(rects, guides, texts, lassos.filter(l => l.id !== selectedItem.id));
                        else pushHistory(rects, guides, texts.filter(t => t.id !== selectedItem.id), lassos);
                        setSelectedItem(null);
                      }}
                      title="Delete Item (Backspace)"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                  
                  {selectedTextNode && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px' }}>
                      <div className="grid-settings">
                        <div className="grid-settings-col">
                           <label>Bg Color</label>
                           <input 
                             type="color" 
                             value={selectedTextNode.bgColor || '#D4FF00'} 
                             onChange={(e) => {
                               setTexts(texts.map(t => t.id === selectedTextNode.id ? { ...t, bgColor: e.target.value } : t));
                             }} 
                             style={{ padding: '0', height: '40px', borderRadius: '8px', cursor: 'pointer' }}
                           />
                        </div>
                        <div className="grid-settings-col">
                           <label>Text Color</label>
                           <input 
                             type="color" 
                             value={selectedTextNode.textColor || '#000000'} 
                             onChange={(e) => {
                               setTexts(texts.map(t => t.id === selectedTextNode.id ? { ...t, textColor: e.target.value } : t));
                             }} 
                             style={{ padding: '0', height: '40px', borderRadius: '8px', cursor: 'pointer' }}
                           />
                        </div>
                      </div>
                      <div className="grid-settings">
                        <div className="grid-settings-col">
                           <label>Font Size</label>
                           <input 
                             type="number" 
                             value={selectedTextNode.fontSize || 24} 
                             onChange={(e) => {
                               setTexts(texts.map(t => t.id === selectedTextNode.id ? { ...t, fontSize: parseInt(e.target.value) || 24 } : t));
                             }} 
                           />
                        </div>
                        <div className="grid-settings-col">
                           <label>Font Family</label>
                           <select 
                             value={selectedTextNode.fontFamily || 'Inter'}
                             onChange={(e) => {
                               setTexts(texts.map(t => t.id === selectedTextNode.id ? { ...t, fontFamily: e.target.value } : t));
                             }}
                           >
                             <option value="Inter">Inter</option>
                             <option value="Roboto">Roboto</option>
                             <option value="Outfit">Outfit</option>
                             <option value="serif">Serif</option>
                           </select>
                        </div>
                      </div>
                    </div>
                  )}
                  
                  {selectedRectNode && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px' }}>
                       <div className="grid-settings-col">
                           <label>Region Name</label>
                           <input 
                             type="text" 
                             value={selectedRectNode.name || ''} 
                             placeholder={`Section ${rects.findIndex(r => r.id === selectedRectNode.id) + 1}`}
                             onChange={(e) => {
                               setRects(rects.map(r => r.id === selectedRectNode.id ? { ...r, name: e.target.value } : r));
                             }} 
                           />
                        </div>
                    </div>
                  )}

                  {selectedLassoNode && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px' }}>
                       <div className="grid-settings-col">
                           <label>Lasso Name</label>
                           <input 
                             type="text" 
                             value={selectedLassoNode.name || ''} 
                             placeholder={`Lasso ${lassos.findIndex(l => l.id === selectedLassoNode.id) + 1}`}
                             onChange={(e) => {
                               setLassos(lassos.map(l => l.id === selectedLassoNode.id ? { ...l, name: e.target.value } : l));
                             }} 
                           />
                        </div>
                    </div>
                  )}
                </div>
              )}

              <div className="tool-section">
                 <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingBottom: '16px', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: '4px' }}>
                    <h3 style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}><Sparkles size={16} color="#D4FF00" /> Auto Capture (Lasso)</h3>
                    <div className="slider-row">
                      <div className="slider-header">
                        <span>Bridge Split (px)</span>
                        <span className="slider-value">{autoCaptureSplitGap}px</span>
                      </div>
                      <input type="range" min="0" max="25" value={autoCaptureSplitGap} onChange={e => setAutoCaptureSplitGap(parseInt(e.target.value) || 0)} />
                    </div>
                    <div className="slider-row">
                      <div className="slider-header">
                        <span>Alpha Cutoff</span>
                        <span className="slider-value">{autoCaptureAlpha}</span>
                      </div>
                      <input type="range" min="1" max="240" value={autoCaptureAlpha} onChange={e => setAutoCaptureAlpha(parseInt(e.target.value) || 50)} />
                    </div>
                    <div className="grid-settings">
                      <div className="grid-settings-col">
                        <label>Min Size (px)</label>
                        <input type="number" min="1" value={autoCaptureMinSize} onChange={e => setAutoCaptureMinSize(Math.max(1, parseInt(e.target.value) || 1))} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => autoCaptureElements(false)} disabled={!imageObj}>
                        Auto Capture
                      </button>
                      <button
                        className={`btn ${mode === 'slice' ? 'btn-primary' : 'btn-dark'}`}
                        style={{ padding: '0 14px' }}
                        onClick={() => setMode(mode === 'slice' ? 'select' : 'slice')}
                        disabled={!imageObj}
                        title="Slice Tool (K) — Drag across a selection to split it"
                      >
                        <Scissors size={18} />
                        <span>Slice</span>
                      </button>
                    </div>
                 </div>
                 <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <h3 style={{ fontSize: '1rem' }}>Auto Grid</h3>
                    <div className="grid-settings">
                      <div className="grid-settings-col">
                        <label>Rows</label>
                        <input type="number" min="1" value={gridRows} onChange={e => setGridRows(Math.max(1, parseInt(e.target.value) || 1))} />
                      </div>
                      <div className="grid-settings-col">
                        <label>Cols</label>
                        <input type="number" min="1" value={gridCols} onChange={e => setGridCols(Math.max(1, parseInt(e.target.value) || 1))} />
                      </div>
                    </div>
                    <button className="btn btn-primary" onClick={generateGrid} disabled={!imageSrc && !isPdf}>
                      Generate Split Grid
                    </button>
                  </div>
              </div>

              <div className="tool-section">
                <h3 style={{ fontSize: '1rem', marginBottom: '8px' }}>Export</h3>
                <div style={{ marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <label style={{ fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', color: 'rgba(255, 255, 255, 0.9)' }}>
                    <input type="checkbox" checked={exportFormat === 'png'} onChange={e => { if(e.target.checked) setExportFormat('png') }} />
                    Export as PNG
                  </label>
                  <label style={{ fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', color: 'rgba(255, 255, 255, 0.9)' }}>
                    <input type="checkbox" checked={exportFormat === 'ico'} onChange={e => { if(e.target.checked) setExportFormat('ico') }} />
                    Export as ICO
                  </label>
                  {exportFormat === 'ico' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: '28px' }}>
                      <select style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '8px', padding: '4px 8px', outline: 'none' }} value={icoSize} onChange={e => setIcoSize(Number(e.target.value))}>
                        <option value={128}>128px</option>
                        <option value={256}>256px</option>
                        <option value={512}>512px</option>
                      </select>
                    </div>
                  )}
                  <label style={{ fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', color: 'rgba(255, 255, 255, 0.9)' }}>
                    <input type="checkbox" checked={exportMode === 'max'} onChange={e => setExportMode(e.target.checked ? 'max' : 'standard')} />
                    Maximum Resolution Export
                  </label>
                </div>
                <button className="btn" onClick={() => { pushHistory([], [], [], []); setSelectedItem(null); setHasAutoCaptured(false); }}>Clear All</button>
                <button className="btn btn-primary" style={{ background: '#00a0ff', color: '#ffffff' }} onClick={saveSections} disabled={(!imageSrc && !isPdf) || (rects.length === 0 && lassos.length === 0 && guides.length === 0)}>
                  Save Sections
                </button>
              </div>

              <div style={{ marginTop: 'auto', paddingTop: '32px', textAlign: 'center', opacity: 0.5, fontSize: '0.8rem', fontWeight: 600 }}>
                made by YKD2741 with ❤️
              </div>
            </aside>
            <button 
              className="btn btn-dark toolbar-close-btn" 
              onClick={() => setIsSidebarOpen(false)}
              title="Close Control Center"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Mobile Bottom Dock */}
        <nav className="mobile-bottom-bar" aria-label="Mobile tools">
          <button className={`btn ${mode === 'select' ? 'active' : ''}`} onClick={() => setMode('select')} title="Select">
            <MousePointer2 size={18} />
          </button>
          <button className={`btn ${mode === 'rect' ? 'active' : ''}`} onClick={() => setMode('rect')} title="Rectangle">
            <Square size={18} />
          </button>
          <button className={`btn ${mode === 'lasso' ? 'active' : ''}`} onClick={() => setMode('lasso')} title="Multi-Lasso">
            <Lasso size={18} />
          </button>
          <button className={`btn ${mode === 'slice' ? 'active' : ''}`} onClick={() => setMode('slice')} title="Slice Tool">
            <Scissors size={18} />
          </button>
          <button className={`btn ${mode === 'text' ? 'active' : ''}`} onClick={() => setMode('text')} title="Text">
            <Type size={18} />
          </button>
          <button className={`btn ${mode === 'guide' ? 'active' : ''}`} onClick={() => setMode('guide')} title="Guides">
            <Grid3X3 size={18} />
          </button>
          <button className={`btn ${mode === 'pan' ? 'active' : ''}`} onClick={() => setMode('pan')} title="Pan">
            <Hand size={18} />
          </button>
          <button className="btn" onClick={() => autoCaptureElements(false)} disabled={!imageObj} title="Auto Capture Transparent Elements" style={{ color: '#D4FF00' }}>
            <Sparkles size={18} />
          </button>
          {selectedItem && (
            <button
              className="btn"
              style={{ color: 'var(--color-danger)' }}
              onClick={() => {
                if (selectedItem.type === 'rect') pushHistory(rects.filter(r => r.id !== selectedItem.id), guides, texts, lassos);
                else if (selectedItem.type === 'lasso') pushHistory(rects, guides, texts, lassos.filter(l => l.id !== selectedItem.id));
                else pushHistory(rects, guides, texts.filter(t => t.id !== selectedItem.id), lassos);
                setSelectedItem(null);
              }}
              title="Delete Selected"
            >
              <Trash2 size={18} />
            </button>
          )}
          <button
            className="btn btn-save-mobile"
            onClick={saveSections}
            disabled={(!imageSrc && !isPdf) || (rects.length === 0 && lassos.length === 0 && guides.length === 0)}
            title="Save Sections"
          >
            <Download size={16} />
            <span>Save</span>
          </button>
        </nav>

        {/* Export & Permission Modal */}
        {isExportModalOpen && (() => {
          const device = detectDeviceOS();
          const pct = exportProgress.total > 0 ? Math.round((exportProgress.current / exportProgress.total) * 100) : 0;
          return (
            <div className="modal-overlay" onClick={() => { if (exportStatus !== 'exporting') setIsExportModalOpen(false); }}>
              <div className="export-modal-card" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0 }}>Export Cropped Sections</h3>
                  {exportStatus !== 'exporting' && (
                    <button
                      className="btn btn-dark"
                      style={{ width: '36px', height: '36px', padding: 0, borderRadius: '50%' }}
                      onClick={() => setIsExportModalOpen(false)}
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>

                <div className="device-badge">
                  {device.isMobile ? <Smartphone size={16} /> : <Monitor size={16} />}
                  <span>Detected: {device.os} {device.isMobile ? '(Mobile)' : '(Desktop)'}</span>
                </div>

                {exportStatus === 'idle' && (
                  <>
                    <div className="permission-box">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#fff', marginBottom: '6px' }}>
                        <ShieldCheck size={18} color="#D4FF00" />
                        <span>{device.supportsFolderPicker ? 'Folder Write Permission' : 'Direct Download Mode'}</span>
                      </div>
                      {device.supportsFolderPicker ? (
                        <span>
                          Ready to export <strong>{exportProgress.total}</strong> {exportFormat.toUpperCase()} file(s). Click below to choose a destination folder and grant write permission, or download them individually.
                        </span>
                      ) : (
                        <span>
                          On <strong>{device.os}</strong>, your browser will download all <strong>{exportProgress.total}</strong> {exportFormat.toUpperCase()} file(s) directly to your Downloads / Files folder.
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {device.supportsFolderPicker ? (
                        <>
                          <button className="btn btn-primary" onClick={() => executeExport(true)}>
                            <FolderOpen size={18} />
                            <span>Grant Folder Access & Export</span>
                          </button>
                          <button className="btn btn-dark" onClick={() => executeExport(false)}>
                            <Download size={18} />
                            <span>Download Files Individually</span>
                          </button>
                        </>
                      ) : (
                        <button className="btn btn-primary" onClick={() => executeExport(false)}>
                          <Download size={18} />
                          <span>Allow & Start Export ({exportProgress.total})</span>
                        </button>
                      )}
                    </div>
                  </>
                )}

                {exportStatus === 'exporting' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: 'rgba(255,255,255,0.85)' }}>
                      <span>Exporting: <strong>{exportProgress.fileName}</strong></span>
                      <span>{exportProgress.current} / {exportProgress.total} ({pct}%)</span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}

                {exportStatus === 'done' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div className="permission-box" style={{ borderColor: 'rgba(212, 255, 0, 0.35)', background: 'rgba(212, 255, 0, 0.08)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#D4FF00', fontWeight: 700, marginBottom: '4px' }}>
                        <CheckCircle2 size={20} />
                        <span>Export Complete!</span>
                      </div>
                      <span>Successfully exported {exportProgress.current} {exportFormat.toUpperCase()} file(s).</span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: '100%' }} />
                    </div>
                    <button className="btn btn-primary" onClick={() => setIsExportModalOpen(false)}>Done</button>
                  </div>
                )}

                {exportStatus === 'error' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div className="permission-box" style={{ borderColor: 'rgba(255, 59, 48, 0.4)', color: '#ff8a80' }}>
                      {exportErrorMsg || 'Something went wrong during export.'}
                    </div>
                    <button className="btn btn-dark" onClick={() => setIsExportModalOpen(false)}>Close</button>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>
    </>
  );
}

export default function App() {
  const [tabs, setTabs] = useState<TabData[]>([{ id: Date.now().toString(), name: 'New Document' }]);
  const [activeTabId, setActiveTabId] = useState<string>(tabs[0].id);

  const addTab = () => {
    const newId = Date.now().toString();
    setTabs([...tabs, { id: newId, name: 'New Document' }]);
    setActiveTabId(newId);
  };

  const closeTab = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newTabs = tabs.filter(t => t.id !== id);
    if (newTabs.length === 0) {
      const newId = Date.now().toString();
      setTabs([{ id: newId, name: 'New Document' }]);
      setActiveTabId(newId);
    } else {
      if (activeTabId === id) {
        setActiveTabId(newTabs[newTabs.length - 1].id);
      }
      setTabs(newTabs);
    }
  };

  const updateTabName = (id: string, name: string) => {
    setTabs(prev => prev.map(t => t.id === id ? { ...t, name } : t));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh', width: '100%', overflow: 'hidden' }}>
      <div className="tabs-content" style={{ flex: 1, position: 'relative' }}>
        {tabs.map(tab => (
          <div 
            key={tab.id} 
            style={{ 
              position: 'absolute', 
              inset: 0,
              zIndex: tab.id === activeTabId ? 10 : 1,
              pointerEvents: tab.id === activeTabId ? 'auto' : 'none'
            }}
          >
            <Editor 
              isActive={tab.id === activeTabId} 
              onFileLoaded={(name) => updateTabName(tab.id, name)}
              tabsUI={
                <div 
                  className="tabs-list" 
                  style={{ flex: 1 }}
                  onWheel={(e) => {
                    if (e.deltaY !== 0) {
                      e.currentTarget.scrollLeft += e.deltaY;
                    }
                  }}
                >
                  {tabs.map(t => (
                    <div 
                      key={t.id} 
                      className={`tab ${t.id === activeTabId ? 'active' : ''}`}
                      onClick={() => setActiveTabId(t.id)}
                    >
                      <div className="tab-name" title={t.name}>{t.name}</div>
                      <div className="tab-close" onClick={(e) => closeTab(t.id, e)}>
                        <X size={14} />
                      </div>
                    </div>
                  ))}
                  <button className="tab-add" onClick={addTab} title="New Tab">
                    <Plus size={18} />
                  </button>
                </div>
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
}
