import {Injectable} from '@angular/core';
import {clone, isArray, isEmpty, isNaN, sortBy} from 'underscore';
import {TranslateService} from '@ngx-translate/core';
import {CoreService} from './core.service';
import {StringDatePipe} from '../pipes/core.pipe';
import {BLOCK_SCOPE_METRICS, DEFAULT_BLOCK_SCOPE_TAGS} from './block-scope.renderer';
import {applyBlockShiftPass, flowDirection, layoutClassicPerWorkflow, layoutOrientation, reserveCollapsedSegmentBoxes, resolveWorkflowLayout} from './block-shift.layout';

declare const mxHierarchicalLayout: any;
declare const mxTooltipHandler: any;
declare const mxUtils: any;
declare const mxGraph: any;
declare const mxImage: any;
declare const mxConstants: any;
declare const saveSvgAsPng: any;
declare const mxOutline: any;
declare const mxEvent: any;
declare const $: any;

@Injectable()
export class WorkflowService {
  preferences: any = {};
  expandedProperties: any = new Map();
  theme = '';
  private jobPath = '';

  constructor(public translate: TranslateService, public coreService: CoreService,
              private stringDatePipe: StringDatePipe) {
    mxTooltipHandler.prototype.delay = 0;
    if (sessionStorage['preferences']) {
      this.preferences = JSON.parse(sessionStorage['preferences']);
    }
  }

  /**
   * Instruction shape sizes: 70% of the original 72 / 68 / 70 px and 110x40
   * Catch. Job 144x40 (80% of the original 180). Segment (2x2 anchors) keeps its size. The symbol
   * pictures are SVG images and scale with the shape automatically.
   */
  static readonly DIAMOND_SIZE = 50;      // was 72: If, Try, Retry, Cycle, Case, When, closers, ...
  static readonly SYMBOL_SIZE = 48;       // was 68: Fork, Lock, Sleep, Prompt, Notices, ...
  static readonly START_END_SIZE = 49;    // was 70: Start / End circles
  static readonly CATCH_WIDTH = 77;       // was 110 (100 when dropped)
  static readonly CATCH_HEIGHT = 28;      // was 40
  static readonly JOB_WIDTH = 144;        // was 180
  static readonly JOB_HEIGHT = 40;
  /**
   * Job names longer than this get 'p-l-md' (left padding), so the centred name
   * does not run into the job icon at the box's left. Was 22 for 180px boxes;
   * the box is 36px narrower, so about 6 characters fewer (~6px per character).
   */
  static readonly JOB_NAME_PAD_CHARS = 16;

  /**
   * Clears what a layout left on the arrows (bend points, label positions, the
   * routing flags the indented / hierarchical layouts set), so the next layout
   * starts clean. For switching between the indented and classic layouts
   * without rebuilding the graph. Call inside a model update.
   */
  static resetEdgeLayout(graph: any): void {
    const model = graph.getModel();
    const edges: any[] = [];
    for (const id of Object.keys(model.cells || {})) {
      const e = model.cells[id];
      if (!e || !e.edge) {
        continue;
      }
      edges.push(e);
      const g = model.getGeometry(e);
      if (g && ((g.points && g.points.length > 0) || g.offset || g.x || g.y)) {
        const ng = g.clone();
        ng.points = null;
        ng.offset = null;
        ng.x = 0;
        ng.y = 0;
        model.setGeometry(e, ng);
      }
    }
    if (edges.length > 0) {
      graph.setCellStyles('noEdgeStyle', null, edges);
      graph.setCellStyles('orthogonal', null, edges);
    }
  }

  /**
   * Keeps a tooltip from staying on screen. mxGraph hides it when the mouse
   * leaves the graph, but not when it leaves across the tooltip itself (the
   * tooltip is a div on document.body). And with tooltip delay 0, a tooltip
   * can be shown just after its graph was taken off the page, with nothing
   * left to hide it. Called from init for every graph; safe to call twice.
   */
  static installTooltipGuards(graph: any): void {
    const handler = graph && graph.tooltipHandler;
    if (!handler || handler._jocTooltipGuards) {
      return;
    }
    handler._jocTooltipGuards = true;
    const hideOnLeave = (div: any) => {
      if (!div || div._jocLeaveGuard) {
        return;
      }
      div._jocLeaveGuard = true;
      mxEvent.addListener(div, 'mouseleave', (evt: any) => {
        const to = evt.relatedTarget;
        const container = graph.container;
        if (!to || !container || !container.contains(to)) {
          handler.hide();
        }
      });
    };
    const init = handler.init;
    handler.init = function (this: any) {
      init.apply(this, arguments);
      hideOnLeave(this.div);
    };
    hideOnLeave(handler.div);
    const show = handler.show;
    handler.show = function (this: any) {
      const container = graph.container;
      if (graph.destroyed || !container || !container.isConnected || container.getClientRects().length === 0) {
        this.hideTooltip();
        return;
      }
      show.apply(this, arguments);
    };
  }

  /**
   * Hides the graph's tooltip and stops its timer, and hides any other
   * mxGraph tooltip still on the page. For redraws and object switches.
   */
  static hideTooltip(graph?: any): void {
    if (graph && graph.tooltipHandler) {
      graph.tooltipHandler.hide();
    }
    $('.mxTooltip').css({visibility: 'hidden'}).empty();
  }

  /**
   * For a graph that is no longer used: hides its tooltip and removes the
   * tooltip div for good (a later timer or mouse event cannot show it again).
   * Only the tooltip handler is destroyed, so late callbacks that still touch
   * the graph keep working.
   */
  static discardTooltip(graph: any): void {
    WorkflowService.hideTooltip(graph);
    if (graph && graph.tooltipHandler && !graph.tooltipHandler.destroyed) {
      graph.tooltipHandler.destroy();
    }
  }

  static computeSegmentHeaderWidth(label: string): number {
    const minWidth = 120;
    const iconReserve = 40; // space for chevron + 3-dot overlays
    const estimatedTextWidth = (label || '').length * 7;
    return Math.max(minWidth, estimatedTextWidth + iconReserve);
  }

  /**
   * Reformat the layout
   */
  static executeLayout(graph: any, prefrences): void {
    const baseRankSpacing = parseInt(prefrences.interRankCellSpacing) * 0.4;
    // New (indented) or old (classic) layout: the user's choice, see
    // setWorkflowLayoutMode(). Classic = mxGraph's hierarchical layout exactly
    // as before the indented layout (no block pass, no extra spacing).
    const layoutMode = resolveWorkflowLayout();
    const classic = layoutMode === 'classic';
    // Block scopes (Try/If tints) add padding above and below each block. Two
    // stacked scopes need room for both paddings, so enforce a minimum rank gap
    // when any enabled block type is present. See block-scope.renderer.ts.
    let hasBlockScopes = false;
    let hasSegments = false;
    let maxBranchCount = 0;
    try {
      const collectAllCellsForLayout = (parent: any): any[] => {
        const children = graph.getChildCells(parent) || [];
        let result = [...children];
        for (const c of children) {
          if (graph.getModel().getChildCount(c) > 0) {
            result = result.concat(collectAllCellsForLayout(c));
          }
        }
        return result;
      };
      const allCellsForLayout = collectAllCellsForLayout(graph.getDefaultParent());
      hasBlockScopes = allCellsForLayout.some((c: any) => DEFAULT_BLOCK_SCOPE_TAGS.includes(c.value?.tagName));
      hasSegments = allCellsForLayout.some((c: any) => c.value?.tagName === 'Segment');
      const forkCells = allCellsForLayout.filter((c: any) => c.value?.tagName === 'Fork');
      const resolveBranchHead = (startCell: any): any => {
        let curr = startCell;
        let hops = 0;
        while (curr && hops < 5) {
          const tag = curr.value?.tagName;
          if (tag && tag !== 'Connection' && tag !== 'Connector') { return curr; }
          const outEdge = (curr.edges || [])
            .find((e: any) => e.source?.id === curr.id);
          curr = outEdge?.target || null;
          hops++;
        }
        return curr;
      };
      maxBranchCount = forkCells.reduce((max: number, fork: any) => {
        const branchEdges = (fork.edges || [])
          .filter((e: any) => e.source?.id === fork.id);
        const hasSegmentBranch = branchEdges.some((e: any) => {
          const head = resolveBranchHead(e.target);
          const headTag = head?.value?.tagName;
          // Segment frames and block scope tints both widen a branch.
          return headTag === 'Segment' || (!classic && DEFAULT_BLOCK_SCOPE_TAGS.includes(headTag));
        });
        if (!hasSegmentBranch) { return max; }
        return Math.max(max, branchEdges.length);
      }, 0);
    } catch (e) {
      maxBranchCount = 0;
    }

    const baseMultiplier = 0.3; // original, unboosted spacing for plain forks
    const intraMultiplier = maxBranchCount === 0
      ? baseMultiplier
      : maxBranchCount <= 3
        ? 1.3
        : Math.min(1.3 + (maxBranchCount - 3) * 0.25, 3.0);

    // Segment frames need the same minimum (padding, header, a visible gap
    // between frames); a small profile rank spacing squeezed them together.
    mxHierarchicalLayout.prototype.interRankCellSpacing = ((hasBlockScopes || hasSegments) && !classic && !isNaN(baseRankSpacing))
      ? Math.max(baseRankSpacing, BLOCK_SCOPE_METRICS.minRankSpacing)
      : baseRankSpacing;
    mxHierarchicalLayout.prototype.intraCellSpacing = parseInt(prefrences.intraCellSpacing) * intraMultiplier;
    // preferences.workflowLayout ('vertical' = top to bottom, 'horizontal' =
    // left to right) decides the direction when set; otherwise orientation.
    // A configured hierarchical layout (Classic mode, or fallback). A factory,
    // because the Classic dependency display lays out each workflow separately.
    const makeLayout = () => {
    const layout = new mxHierarchicalLayout(graph, layoutOrientation(prefrences.workflowLayout, prefrences.orientation));
    const origIsVertexIgnored = layout.isVertexIgnored.bind(layout);
    layout.isVertexIgnored = function(vertex: any) {
      if (vertex?.value?.tagName === 'SegmentContainer') { return true; }
      return origIsVertexIgnored(vertex);
    };
    // Which cells an arrow connects: from the MODEL, not the arrow's drawn
    // state. mxHierarchicalLayout normally asks the drawn state (e.g. an arrow
    // from a step hidden in a collapsed Segment is drawn from the Segment).
    // The layout now runs inside the model update of loading / folding, where
    // drawn states are still from before the change: steps jumped to the top
    // right, gaps stayed after collapsing. mxGraphView.getVisibleTerminal gives
    // the same answer computed from the model's collapsed / visible flags.
    layout.getVisibleTerminal = function(edge: any, source: boolean) {
      const cache = source ? this.edgeSourceTermCache : this.edgesTargetTermCache;
      const cached = cache.get(edge);
      if (cached != null) {
        return cached;
      }
      let terminal = this.graph.view.getVisibleTerminal(edge, source);
      if (terminal != null) {
        if (this.isPort(terminal)) {
          terminal = this.graph.model.getParent(terminal);
        }
        cache.put(edge, terminal);
      }
      return terminal;
    };
    return layout;
    };
    const layout = makeLayout();
    graph.getModel().__blockLayoutMode = 'hierarchical';
    graph.getModel().__blockLayoutDir = flowDirection(prefrences.workflowLayout, prefrences.orientation);
    const runBlockPass = () => applyBlockShiftPass(graph, prefrences.orientation,
      mxHierarchicalLayout.prototype.intraCellSpacing,
      mxHierarchicalLayout.prototype.interRankCellSpacing,
      prefrences.workflowLayout);
    // The indented layout computes every position itself, so the (slow, on
    // large workflows) hierarchical layout is not needed first. It is tried for
    // EVERY workflow, not only those with blocks (Try, If, ...): a workflow of
    // only Segments and jobs, or a plain job chain, is indented too (as one
    // column). Only when the indented pass cannot handle the workflow does the
    // hierarchical layout run.
    const indented = layoutMode === 'indented';
    if (indented && runBlockPass()) {
      return;
    }
    // Hierarchical layout (classic, or the indented pass declined). Collapsed
    // Segment boxes get their size for the layout, so it leaves room for them.
    const model = graph.getModel();
    model.beginUpdate();
    try {
      const restoreSegments = reserveCollapsedSegmentBoxes(graph);
      try {
        // Classic with several workflows (the order view's dependency display):
        // each workflow laid out on its own, dependents beside the main one
        // across the flow, cross connections on a lane. Otherwise (the editor, a
        // single workflow) the plain layout.
        const horizontalFlow = flowDirection(prefrences.workflowLayout, prefrences.orientation) === 'horizontal';
        if (!(classic && layoutClassicPerWorkflow(graph, makeLayout, mxHierarchicalLayout.prototype.interRankCellSpacing, horizontalFlow, restoreSegments))) {
          layout.execute(graph.getDefaultParent());
          if (hasBlockScopes && layoutMode === 'structured') {
            // Structured layout: refine the hierarchical result; see DEFAULT_WORKFLOW_LAYOUT.
            runBlockPass();
          }
        }
      } finally {
        restoreSegments();
      }
    } finally {
      model.endUpdate();
    }
  }

  static svgToImageURL(svgString: string): string {
    const base64Data = window.btoa(svgString);
    return 'data:image/svg+xml;base64,' + base64Data;
  }

  static setStyleToSymbol(name: string, colorCode: string, theme: string, graph: any = null): any {
    let svg: any;
    let color = '#333333';
    let color2 = '#ffffff';
    if (theme === 'dark') {
      color = '#ffffff';
      color2 = '#333333';
    }
    if (name === 'fork') {
      let path = '<path d="M32.54,30.5 L32,30.5 C29.63,30.5 28.46,29.36 26.99,27.92 C26.33,27.29 25.64,26.6 24.83,26.03 C25.73,25.43 26.45,24.71 27.11,24.05 C28.55,22.64 29.69,21.5 32,21.5 L32.54,21.5 L32.54,23.15 L38,20 L32.54,16.85 L32.54,18.5 L32,18.5 C28.46,18.5 26.63,20.3 25.01,21.92 C23.54,23.36 22.37,24.5 20,24.5 L19.61,24.5 L14.15,24.5 L14.15,27.5 L19.61,27.5 L20,27.5 C22.31,27.5 23.45,28.64 24.89,30.05 C26.45,31.58 28.4,33.5 32,33.5 L32.54,33.5 L32.54,35.15 L38,32 L32.54,28.85 L32.54,30.5 Z" id="Shape" fill="#fafafa" fill-rule="nonzero"></path>';
      if (theme !== 'dark') {
        path = '<path d="M32.54,30.5 L32,30.5 C29.63,30.5 28.46,29.36 26.99,27.92 C26.33,27.29 25.64,26.6 24.83,26.03 C25.73,25.43 26.45,24.71 27.11,24.05 C28.55,22.64 29.69,21.5 32,21.5 L32.54,21.5 L32.54,23.15 L38,20 L32.54,16.85 L32.54,18.5 L32,18.5 C28.46,18.5 26.63,20.3 25.01,21.92 C23.54,23.36 22.37,24.5 20,24.5 L19.61,24.5 L14.15,24.5 L14.15,27.5 L19.61,27.5 L20,27.5 C22.31,27.5 23.45,28.64 24.89,30.05 C26.45,31.58 28.4,33.5 32,33.5 L32.54,33.5 L32.54,35.15 L38,32 L32.54,28.85 L32.54,30.5 Z" id="Shape" fill="#50514f" fill-rule="nonzero"></path>';
      }
      const fillColor = colorCode || '#FFEE73';
      svg = '<svg width="48px" height="48px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="grad2" y1="100%" x2="100%" y2="0%"><stop offset="0%" style="stop-color:' + fillColor + ';stop-opacity:1" /><stop offset="100%" style="stop-color:' + color2 + ';stop-opacity:1" /></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g id="noun_fork_60030" transform="translate(24.000000, 24.000000) rotate(90.000000) translate(-24.000000, -24.000000) translate(-2.000000, -2.000000)"><rect id="Rectangle-33" stroke="' + fillColor + '" fill="url(#grad2)" transform="translate(25.955844, 26.044156) rotate(45.000000) translate(-25.955844, -26.044156) " x="8.45584412" y="8.54415588" width="35" height="35" rx="4"></rect>' + path + '</g></g></svg>';
    } else if (name === 'join') {
      let path = ' <g id="noun_fork_60030-copy" transform="translate(24.000000, 24.000000) rotate(270.000000) translate(-24.000000, -24.000000) translate(12.000000, 12.000000)" fill="#fafafa" fill-rule="nonzero"><path d="M23.79,16.5 L23.25,16.5 C20.88,16.5 19.71,15.36 18.24,13.92 C17.58,13.29 16.89,12.6 16.08,12.03 C16.98,11.43 17.7,10.71 18.36,10.05 C19.8,8.64 20.94,7.5 23.25,7.5 L23.79,7.5 L23.79,4.5 L23.25,4.5 C19.71,4.5 17.88,6.3 16.26,7.92 C14.79,9.36 13.62,10.5 11.25,10.5 L10.86,10.5 L5.4,10.5 L5.4,13.5 L10.86,13.5 L11.25,13.5 C13.56,13.5 14.7,14.64 16.14,16.05 C17.7,17.58 19.65,19.5 23.25,19.5 L23.79,19.5 L23.79,16.5 Z" id="Shape"></path><polygon id="Shape" transform="translate(4.140452, 11.310751) rotate(-60.000000) translate(-4.140452, -11.310751) " points="1.41045183 12.8107506 1.41045183 14.4607506 6.87045183 11.3107506 1.41045183 8.16075065 1.41045183 9.81075065"></polygon></g>';
      if (theme !== 'dark') {
        path = '<g id="noun_fork_60030-copy" transform="translate(24.000000, 24.000000) rotate(270.000000) translate(-24.000000, -24.000000) translate(12.000000, 12.000000)" fill="#50514f" fill-rule="nonzero"><path d="M23.79,16.5 L23.25,16.5 C20.88,16.5 19.71,15.36 18.24,13.92 C17.58,13.29 16.89,12.6 16.08,12.03 C16.98,11.43 17.7,10.71 18.36,10.05 C19.8,8.64 20.94,7.5 23.25,7.5 L23.79,7.5 L23.79,4.5 L23.25,4.5 C19.71,4.5 17.88,6.3 16.26,7.92 C14.79,9.36 13.62,10.5 11.25,10.5 L10.86,10.5 L5.4,10.5 L5.4,13.5 L10.86,13.5 L11.25,13.5 C13.56,13.5 14.7,14.64 16.14,16.05 C17.7,17.58 19.65,19.5 23.25,19.5 L23.79,19.5 L23.79,16.5 Z" id="Shape"></path><polygon id="Shape" transform="translate(4.140452, 11.310751) rotate(-60.000000) translate(-4.140452, -11.310751) " points="1.41045183 12.8107506 1.41045183 14.4607506 6.87045183 11.3107506 1.41045183 8.16075065 1.41045183 9.81075065"></polygon></g>';
      }
      const fillColor = colorCode || '#FFEE73';
      svg = '<svg width="48px" height="48px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" ><defs><linearGradient id="grad2"  y1="100%" x2="100%" y2="0%"><stop offset="0%" style="stop-color:' + fillColor + ';stop-opacity:1" /><stop offset="100%" style="stop-color:' + color2 + ';stop-opacity:1" /></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g id="icon-merge"><g id="noun_fork_60030" transform="translate(24.000000, 24.000000) rotate(90.000000) translate(-24.000000, -24.000000) translate(-2.000000, -2.000000)" fill="url(#grad2)" stroke="' + fillColor + '"><rect id="Rectangle-33" transform="translate(25.955844, 26.044156) rotate(45.000000) translate(-25.955844, -26.044156) " x="8.45584412" y="8.54415588" width="35" height="35" rx="4"></rect></g>' + path + '</g></g></svg>';
    } else if (name === 'forkList') {
      const fillColor = colorCode || '#97B0FF';
      svg = '<svg width="52px" height="52px" viewBox="0 0 52 52" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="' + fillColor + '" offset="0%"></stop><stop stop-color="' + color2 + '" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g id="fork" transform="translate(1.000000, 1.000000)" fill-rule="nonzero"><g id="noun_fork_60030" transform="translate(24.748737, 24.748737) rotate(90.000000) translate(-24.748737, -24.748737) "><rect id="Rectangle-33" stroke="' + fillColor + '" fill="url(#linearGradient-1)" transform="translate(24.748737, 24.748737) rotate(45.000000) translate(-24.748737, -24.748737) " x="7.24873734" y="7.24873734" width="35" height="35" rx="4"></rect><g id="noun_fork_60030-copy-2" transform="translate(13.000000, 12.497475)" fill="' + color + '"><path d="M18.54,2.85 L24,6 L18.54,9.15 L18.54,7.5 L18,7.5 C15.69,7.5 14.55,8.64 13.11,10.05 C12.45,10.71 11.73,11.43 10.83,12.03 C11.64,12.6 12.33,13.29 12.99,13.92 C14.39875,15.3 15.5319792,16.4044792 17.7098915,16.4941233 L18,16.5 L18.54,16.5 L18.54,14.85 L24,18 L18.54,21.15 L18.54,19.5 L18,19.5 C14.4,19.5 12.45,17.58 10.89,16.05 C10.0856923,15.2624487 9.37497704,14.5591306 8.50170293,14.0916454 L8.50081732,9.93957451 C9.4262588,9.4694162 10.1690375,8.7438 11.01,7.92 C12.576,6.354 14.3382333,4.6198 17.6516444,4.50592667 L18,4.5 L18.54,4.5 L18.54,2.85 Z M6.75,4 C7.16421356,4 7.5,4.33578644 7.5,4.75 L7.5,19.25 C7.5,19.6642136 7.16421356,20 6.75,20 C6.33578644,20 6,19.6642136 6,19.25 L6,4.75 C6,4.33578644 6.33578644,4 6.75,4 Z M3.75,4 C4.16421356,4 4.5,4.33578644 4.5,4.75 L4.5,19.25 C4.5,19.6642136 4.16421356,20 3.75,20 C3.33578644,20 3,19.6642136 3,19.25 L3,4.75 C3,4.33578644 3.33578644,4 3.75,4 Z M0.75,4 C1.16421356,4 1.5,4.33578644 1.5,4.75 L1.5,19.25 C1.5,19.6642136 1.16421356,20 0.75,20 C0.335786438,20 -3.47438424e-16,19.6642136 -3.98164955e-16,19.25 L4.89703974e-16,4.75 C4.38977443e-16,4.33578644 0.335786438,4 0.75,4 Z" id="Combined-Shape"></path></g></g></g></g></svg>';
    } else if (name === 'closeForkList') {
      const fillColor = colorCode || '#97B0FF';
      svg = '<svg width="52px" height="52px" viewBox="0 0 52 52" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="' + fillColor + '" offset="0%"></stop><stop stop-color="' + color2 + '" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g transform="translate(1.000000, 1.000000)"><g id="noun_fork_60030" transform="translate(24.748737, 24.748737) rotate(90.000000) translate(-24.748737, -24.748737) " fill="url(#linearGradient-1)" fill-rule="nonzero" stroke="' + fillColor + '"><rect id="Rectangle-33" transform="translate(24.748737, 24.748737) rotate(45.000000) translate(-24.748737, -24.748737) " x="7.24873734" y="7.24873734" width="35" height="35" rx="4"></rect></g><g id="noun_fork_60030-copy-2" transform="translate(25.000000, 25.000000) scale(1, -1) rotate(90.000000) translate(-25.000000, -25.000000) translate(13.000000, 13.000000)" fill="' + color + '"><path d="M23.79,4.5 L23.79,7.5 L23.25,7.5 C20.94,7.5 19.8,8.64 18.36,10.05 C17.7,10.71 16.98,11.43 16.08,12.03 C16.89,12.6 17.58,13.29 18.24,13.92 C19.71,15.36 20.88,16.5 23.25,16.5 L23.25,16.5 L23.79,16.5 L23.79,19.5 L23.25,19.5 C19.65,19.5 17.7,17.58 16.14,16.05 C15.5766667,15.4984028 15.0592454,14.9881264 14.4997275,14.5712579 L14.4995262,9.48221771 C15.1048583,9.05053792 15.6572063,8.5104918 16.26,7.92 C17.88,6.3 19.71,4.5 23.25,4.5 L23.25,4.5 L23.79,4.5 Z M5.999,13.5 L5.4,13.5 L5.4,10.5 L5.999,10.5 L5.999,13.5 Z" id="Combined-Shape" fill-rule="nonzero"></path><path d="M17.5,14.25 C17.9142136,14.25 18.25,14.5857864 18.25,15 C18.25,15.4142136 17.9142136,15.75 17.5,15.75 L3,15.75 C2.58578644,15.75 2.25,15.4142136 2.25,15 C2.25,14.5857864 2.58578644,14.25 3,14.25 L17.5,14.25 Z M17.5,11.25 C17.9142136,11.25 18.25,11.5857864 18.25,12 C18.25,12.4142136 17.9142136,12.75 17.5,12.75 L3,12.75 C2.58578644,12.75 2.25,12.4142136 2.25,12 C2.25,11.5857864 2.58578644,11.25 3,11.25 L17.5,11.25 Z M17.5,8.25 C17.9142136,8.25 18.25,8.58578644 18.25,9 C18.25,9.41421356 17.9142136,9.75 17.5,9.75 L3,9.75 C2.58578644,9.75 2.25,9.41421356 2.25,9 C2.25,8.58578644 2.58578644,8.25 3,8.25 L17.5,8.25 Z" id="Combined-Shape" transform="translate(10.250000, 12.000000) rotate(90.000000) translate(-10.250000, -12.000000) "></path><polygon fill-rule="nonzero" transform="translate(4.140452, 11.310751) rotate(-60.000000) translate(-4.140452, -11.310751) " points="1.41045183 12.8107506 1.41045183 14.4607506 6.87045183 11.3107506 1.41045183 8.16075065 1.41045183 9.81075065"></polygon></g></g></g></svg>';
    } else if (name === 'lock') {
      const fillColor = colorCode || '#d4baff';
      svg = '<svg width="50px" height="50px" viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="' + fillColor + '" offset="0%"></stop><stop stop-color="' + color2 + '" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g fill-rule="nonzero"><g transform="translate(25.000000, 25.000000) rotate(90.000000) translate(-25.000000, -25.000000) "><rect stroke="' + fillColor + '" fill="url(#linearGradient-1)" transform="translate(24.955844, 25.044156) rotate(45.000000) translate(-24.955844, -25.044156) " x="7.45584417" y="7.544156" width="35" height="35" rx="4"></rect><g transform="translate(25.000000, 25.000000) rotate(-90.000000) translate(-25.000000, -25.000000) translate(13.000000, 13.000000)" fill="' + color + '"><path d="M12,1.5 C14.7273287,1.5 17.0094053,3.13098933 17.5864163,5.31512764 C17.08783,5.60061864 16.4844995,5.65550598 15.9379167,5.45512365 C15.4565605,3.98001796 13.8757001,2.9 12,2.9 C9.74065332,2.9 7.90909095,4.46700338 7.90909095,6.4 L7.90909095,6.4 L7.90909095,8.5 L14.9999999,8.499 L15,8.5 L17.7269999,8.561 C19.5642353,8.89080629 20.9019887,10.235545 20.9948437,11.8226924 L21,12 L21,19 C21,20.9329966 19.1684375,22.5 16.9090909,22.5 L16.9090909,22.5 L7.09090914,22.5 C4.83156246,22.5 3,20.9329966 3,19 L3,19 L3,12 C2.99960326,10.3365598 4.36772903,8.90268801 6.27272733,8.57 L6.27272733,8.57 L6.27272733,6.4 C6.27272733,3.69380473 8.83691464,1.5 12,1.5 Z M16.9090909,9.9 L7.09090914,9.9 C5.73530113,9.9 4.63636371,10.840202 4.63636371,12 L4.63636371,12 L4.63636371,19 C4.63636371,20.159798 5.73530113,21.1 7.09090914,21.1 L7.09090914,21.1 L16.9090909,21.1 C18.2646989,21.1 19.3636363,20.159798 19.3636363,19 L19.3636363,19 L19.3636363,12 C19.3636363,10.840202 18.2646989,9.9 16.9090909,9.9 L16.9090909,9.9 Z M12.1789153,12.7026676 C13.0109567,12.7809635 13.6397863,13.3838555 13.6363775,14.1 C13.6334866,14.7011593 13.1823449,15.2336383 12.5154545,15.423 L13.1209091,16.97 C13.2780182,17.3852102 13.1049688,17.8397604 12.6921755,18.096158 C12.2793823,18.3525555 11.7206177,18.3525555 11.3078245,18.096158 C10.8950312,17.8397604 10.7219818,17.3852102 10.8790909,16.97 L11.4845455,15.423 C10.690102,15.1974066 10.2227376,14.4952412 10.4013274,13.7955801 C10.5799172,13.095919 11.3468739,12.6243718 12.1789153,12.7026676 Z" id="Combined-Shape"></path></g></g></g></g></svg>';
    } else if (name === 'closeLock') {
      const fillColor = colorCode || '#d4baff';
      svg = '<svg width="50px" height="50px" viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="' + fillColor + '" offset="0%"></stop><stop stop-color="' + color2 + '" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g fill-rule="nonzero"><g transform="translate(25.000000, 25.000000) rotate(90.000000) translate(-25.000000, -25.000000) "><rect stroke="' + fillColor + '" fill="url(#linearGradient-1)" transform="translate(24.955844, 25.044156) rotate(45.000000) translate(-24.955844, -25.044156) " x="7.45584417" y="7.544156" width="35" height="35" rx="4"></rect><g transform="translate(25.000000, 25.000000) rotate(-90.000000) translate(-25.000000, -25.000000) translate(13.000000, 13.000000)" fill="' + color + '"><path d="M17.7272727,8.57 L17.7272727,6.4 C17.7272727,3.69380473 15.1630854,1.5 12,1.5 C8.83691464,1.5 6.27272733,3.69380473 6.27272733,6.4 L6.27272733,8.57 C4.36772903,8.90268801 2.99960326,10.3365598 3,12 L3,19 C3,20.9329966 4.83156246,22.5 7.09090914,22.5 L16.9090909,22.5 C19.1684375,22.5 21,20.9329966 21,19 L21,12 C21.0003967,10.3365598 19.632271,8.90268801 17.7272727,8.57 Z M7.90909095,6.4 C7.90909095,4.46700338 9.74065332,2.9 12,2.9 C14.2593467,2.9 16.0909091,4.46700338 16.0909091,6.4 L16.0909091,8.5 L7.90909095,8.5 L7.90909095,6.4 Z M19.3636363,19 C19.3636363,20.159798 18.2646989,21.1 16.9090909,21.1 L7.09090914,21.1 C5.73530113,21.1 4.63636371,20.159798 4.63636371,19 L4.63636371,12 C4.63636371,10.840202 5.73530113,9.9 7.09090914,9.9 L16.9090909,9.9 C18.2646989,9.9 19.3636363,10.840202 19.3636363,12 L19.3636363,19 Z M13.6363775,14.1 C13.6334866,14.7011593 13.1823449,15.2336383 12.5154545,15.423 L13.1209091,16.97 C13.2780182,17.3852102 13.1049688,17.8397604 12.6921755,18.096158 C12.2793823,18.3525555 11.7206177,18.3525555 11.3078245,18.096158 C10.8950312,17.8397604 10.7219818,17.3852102 10.8790909,16.97 L11.4845455,15.423 C10.690102,15.1974066 10.2227376,14.4952412 10.4013274,13.7955801 C10.5799172,13.095919 11.3468739,12.6243718 12.1789153,12.7026676 C13.0109567,12.7809635 13.6397863,13.3838555 13.6363775,14.1 Z" id="Shape"></path></g></g></g></g></svg>';
    } else if (name === 'addOrder') {
      const fillColor = colorCode || '#ffb481';
      svg = '<svg width="52px" height="52px" viewBox="0 0 52 52" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="' + fillColor + '" offset="0%"></stop><stop stop-color="' + color2 + '" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g transform="translate(1.000000, 1.000000)"><g id="noun_fork_60030" transform="translate(24.748737, 24.748737) rotate(90.000000) translate(-24.748737, -24.748737) " fill="url(#linearGradient-1)" fill-rule="nonzero" stroke="' + fillColor + '"><rect id="Rectangle-33" transform="translate(24.748737, 24.748737) rotate(45.000000) translate(-24.748737, -24.748737) " x="7.24873734" y="7.24873734" width="35" height="35" rx="4"></rect></g><g id="noun_Add-Receipt_783557" transform="translate(13.000000, 14.000000)" fill="' + color + '"><path d="M15.9560181,14.9122362 L12.4359743,14.9122362 L12.4359743,13.6516532 L15.9560181,13.6516532 L15.9560181,10.0879853 L17.2011698,10.0879853 L17.2011698,13.6516532 L20.7212136,13.6516532 L20.7212136,14.9122362 L17.2011698,14.9122362 L17.2011698,18.4759041 L15.9560181,18.4759041 L15.9560181,14.9122362 Z M4.5,9.26058293 L15.5,9.26058293 L15.5,8 L4.5,8 L4.5,9.26058293 Z M4.5,6.26058293 L17.2,6.26058293 L17.2,5 L4.5,5 L4.5,6.26058293 Z M4.5,12.2605829 L13.7085193,12.2605829 L13.7085193,11 L4.5,11 L4.5,12.2605829 Z M4.5,14.9105829 L10.9959564,14.9105829 L10.9959564,13.65 L4.5,13.65 L4.5,14.9105829 Z" id="Shape"></path></g></g></g></svg>';
    } else if (name === 'expectNotices') {
      svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" fill-rule="evenodd"><rect width="16.8" height="16.8" x="4" y="4" fill="none" fill-rule="nonzero" stroke="' + (colorCode || color) + '" stroke-width=".5" rx="1.92" transform="rotate(45 12.4 12.4)"/><g stroke="' + (colorCode || color) + '" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.212" transform="translate(8 8)"><polyline points="4.762 4.762 7.619 7.619 4.762 10.476"/><path d="M5.71428571,4.26325641e-14 L3.80952381,4.26325641e-14 C1.70571429,4.26325641e-14 -3.3158661e-14,1.70571429 -3.3158661e-14,3.80952381 L-3.3158661e-14,3.80952381 C-3.3158661e-14,5.91333333 1.70571429,7.61904762 3.80952381,7.61904762 L7.61904762,7.61904762"/></g></g></svg>';
    } else if (name === 'postNotices') {
      svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" fill-rule="evenodd"><rect width="16.8" height="16.8" x="4" y="4" stroke="' + (colorCode || color) + '" stroke-width=".5" rx="1.92" transform="rotate(45 12.4 12.4)"/><g stroke="' + (colorCode || color) + '" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.212" transform="matrix(1 0 0 -1 8 17)"><polyline points="4.762 4.762 7.619 7.619 4.762 10.476"/><path d="M5.71428571,4.26325641e-14 L3.80952381,4.26325641e-14 C1.70571429,4.26325641e-14 -3.3158661e-14,1.70571429 -3.3158661e-14,3.80952381 L-3.3158661e-14,3.80952381 C-3.3158661e-14,5.91333333 1.70571429,7.61904762 3.80952381,7.61904762 L7.61904762,7.61904762"/></g></g></svg>';
    } else if (name === 'consumeNotices') {
      const fillColor = colorCode || '#00E0F5';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M28.0797 46.9203L47.1716 27.8284C48.7337 26.2663 48.7337 23.7337 47.1716 22.1716L28.0797 3.07969C26.5176 1.51759 23.9849 1.51759 22.4228 3.07969L3.33095 22.1716C1.76885 23.7337 1.76885 26.2663 3.33095 27.8284L22.4228 46.9203C23.9849 48.4824 26.5176 48.4824 28.0797 46.9203Z" fill="url(#paint0_linear_8_184)" stroke="' + fillColor + '"/><path d="M26.7583 31.0654C26.7207 31.0267 26.6689 31.0048 26.6149 31.0048C26.5609 31.0048 26.5092 31.0267 26.4715 31.0654L26.1063 31.4411C26.0308 31.5187 26.0308 31.6423 26.1063 31.7199L27.4849 33.1372H18.1966C16.2828 33.1372 14.7156 31.5336 14.7156 29.5512C14.7156 27.6384 16.1748 26.0781 17.9966 25.971V31.0303C17.9966 31.0847 18.0187 31.1367 18.0579 31.1744C18.097 31.2121 18.1498 31.2322 18.2042 31.2302L19.0075 31.1999C19.115 31.1958 19.2 31.1075 19.2 31V25.036C19.2 24.9263 19.1117 24.8371 19.0021 24.836C17.2089 24.8175 15.9021 25.3656 15.0441 26.2482C14.1882 27.1287 13.8 28.3204 13.8 29.5512C13.8 32.0362 15.767 34.0676 18.1966 34.0676H27.4849L26.1063 35.4849C26.0308 35.5625 26.0308 35.6861 26.1063 35.7638L26.4715 36.1394C26.5092 36.1782 26.5609 36.2 26.6149 36.2C26.6689 36.2 26.7207 36.1781 26.7583 36.1394L29.0887 33.7418C29.1641 33.6642 29.1641 33.5406 29.0887 33.463L26.7583 31.0654ZM31.8034 16.9324H22.5149L23.893 15.5143C23.9685 15.4367 23.9685 15.3131 23.893 15.2355L23.5285 14.8606C23.4908 14.8218 23.4391 14.8 23.3851 14.8C23.3311 14.8 23.2793 14.8219 23.2417 14.8606L20.9113 17.2582C20.8359 17.3358 20.8359 17.4594 20.9114 17.537L23.2424 19.9339C23.2801 19.9726 23.3318 19.9944 23.3858 19.9944C23.4398 19.9944 23.4916 19.9726 23.5292 19.9338L23.8937 19.5589C23.9692 19.4813 23.9692 19.3577 23.8937 19.2801L22.5151 17.8628H31.8034C33.7172 17.8628 35.2844 19.4664 35.2844 21.4488C35.2844 23.3616 33.8252 24.9219 32.0034 25.029V19.6556C32.0034 19.5452 31.9138 19.4556 31.8034 19.4556H31C30.8895 19.4556 30.8 19.5452 30.8 19.6556V25.7652C30.8 25.8756 30.8895 25.9652 31 25.9652C32.7291 25.9652 34.0327 25.4697 34.9056 24.6451C35.7789 23.8201 36.2 22.6852 36.2 21.4488C36.2 18.963 34.233 16.9324 31.8034 16.9324Z" fill="' + color + '" stroke="' + (colorCode || color) + '" stroke-width="0.4" stroke-linejoin="round"/><path d="M21.8 28.4463C21.8 28.5568 21.8895 28.6463 22 28.6463H22.5156C22.6261 28.6463 22.7156 28.5568 22.7156 28.4463V28.0773C22.7156 26.9816 23.4377 26.0065 24.4655 25.7044L24.4661 25.7042C24.6399 25.6526 24.7638 25.5036 24.7908 25.3279L24.7908 25.3279L24.791 25.3265C24.8169 25.1501 24.7412 24.9712 24.5921 24.8703L24.5919 24.8702C24.315 24.6834 24.1486 24.3689 24.1486 24.0268C24.1486 23.4661 24.5914 23.0188 25.1231 23.0188C25.6548 23.0188 26.0976 23.4661 26.0976 24.0268C26.0976 24.3681 25.9313 24.6827 25.6541 24.8703L25.6538 24.8706C25.5043 24.9722 25.4293 25.1502 25.4552 25.3265C25.4813 25.5043 25.6073 25.6529 25.7801 25.7042L25.7807 25.7044C26.8078 26.0065 27.5299 26.9816 27.5299 28.0773V28.4463C27.5299 28.5568 27.6194 28.6463 27.7299 28.6463H28.2462C28.3567 28.6463 28.4462 28.5568 28.4462 28.4463V28.0773C28.4462 26.8214 27.7576 25.6779 26.7028 25.0907C26.9033 24.7792 27.0139 24.4108 27.0139 24.0268C27.0139 22.9634 26.1713 22.0885 25.1238 22.0885C24.0763 22.0885 23.2344 22.9635 23.2344 24.0268C23.2344 24.4108 23.345 24.779 23.545 25.0905C22.4888 25.6776 21.8 26.8212 21.8 28.0773V28.4463Z" fill="' + color + '" stroke="' + (colorCode || color) + '" stroke-width="0.4" stroke-linejoin="round"/><defs><linearGradient id="paint0_linear_8_184" x1="25.2513" y1="0.251263" x2="25.2513" y2="49.7487" gradientUnits="userSpaceOnUse"><stop stop-color="' + fillColor + '"/><stop offset="1" stop-color="' + color2 + '"/></linearGradient></defs></svg>';
    } else if (name === 'closeConsumeNotices') {
      const fillColor = colorCode || '#00E0F5';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M28.0797 46.9203L47.1716 27.8284C48.7337 26.2663 48.7337 23.7337 47.1716 22.1716L28.0797 3.07969C26.5176 1.51759 23.9849 1.51759 22.4228 3.07969L3.33095 22.1716C1.76885 23.7337 1.76885 26.2663 3.33095 27.8284L22.4228 46.9203C23.9849 48.4824 26.5176 48.4824 28.0797 46.9203Z" fill="url(#paint0_linear_8_180)" stroke="' + fillColor + '"/><path d="M26.7583 31.0654C26.7207 31.0267 26.6689 31.0048 26.6149 31.0048C26.5609 31.0048 26.5092 31.0267 26.4715 31.0654L26.1063 31.4411C26.0308 31.5187 26.0308 31.6423 26.1063 31.7199L27.4849 33.1373H18.1966C16.2828 33.1373 14.7156 31.5336 14.7156 29.5512C14.7156 27.5688 16.2828 25.9652 18.1966 25.9652H20.7031C20.8136 25.9652 20.9031 25.8756 20.9031 25.7652V25.2348C20.9031 25.1244 20.8136 25.0348 20.7031 25.0348H18.1966C15.7663 25.0348 13.8 27.0662 13.8 29.5512C13.8 32.0362 15.767 34.0676 18.1966 34.0676H27.4849L26.1063 35.4849C26.0308 35.5625 26.0308 35.6861 26.1063 35.7638L26.4715 36.1394C26.5092 36.1782 26.5609 36.2 26.6149 36.2C26.6689 36.2 26.7207 36.1781 26.7583 36.1394L29.0887 33.7418C29.1641 33.6642 29.1641 33.5406 29.0887 33.463L26.7583 31.0654ZM29.2969 25.0348C29.1864 25.0348 29.0969 25.1244 29.0969 25.2348V25.7652C29.0969 25.8756 29.1864 25.9652 29.2969 25.9652H31.8034C34.233 25.9652 36.2 23.9346 36.2 21.4488C36.2 18.963 34.233 16.9324 31.8034 16.9324H22.5149L23.893 15.5143C23.9685 15.4367 23.9685 15.3131 23.893 15.2355L23.5285 14.8606C23.4908 14.8218 23.4391 14.8 23.3851 14.8C23.3311 14.8 23.2793 14.8219 23.2417 14.8606L20.9113 17.2582C20.8359 17.3358 20.8359 17.4594 20.9114 17.537L23.2424 19.9339C23.2801 19.9726 23.3318 19.9944 23.3858 19.9944C23.4398 19.9944 23.4916 19.9726 23.5292 19.9338L23.8937 19.5589C23.9692 19.4813 23.9692 19.3577 23.8937 19.2801L22.5151 17.8628H31.8034C33.7172 17.8628 35.2844 19.4664 35.2844 21.4488C35.2844 23.4312 33.7172 25.0348 31.8034 25.0348H29.2969ZM21.6776 28.4463C21.6776 28.5568 21.7671 28.6463 21.8776 28.6463H22.3932C22.5037 28.6463 22.5932 28.5568 22.5932 28.4463V28.0773C22.5932 26.9816 23.3153 26.0065 24.3431 25.7044L24.3437 25.7042C24.5175 25.6526 24.6414 25.5036 24.6684 25.3279L24.6686 25.3265C24.6946 25.1501 24.6188 24.9712 24.4697 24.8703L24.4695 24.8702C24.1926 24.6834 24.0262 24.3689 24.0262 24.0268C24.0262 23.4661 24.469 23.0188 25.0007 23.0188C25.5324 23.0188 25.9752 23.4661 25.9752 24.0268C25.9752 24.3681 25.8089 24.6827 25.5317 24.8703L25.5314 24.8706C25.3819 24.9722 25.3069 25.1502 25.3328 25.3265C25.3589 25.5043 25.4849 25.6529 25.6577 25.7042L25.6583 25.7044C26.6854 26.0065 27.4075 26.9816 27.4075 28.0773V28.4463C27.4075 28.5568 27.497 28.6463 27.6075 28.6463H28.1238C28.2343 28.6463 28.3238 28.5568 28.3238 28.4463V28.0773C28.3238 26.8214 27.6352 25.6779 26.5804 25.0907C26.7809 24.7791 26.8915 24.4108 26.8915 24.0268C26.8915 22.9634 26.0489 22.0885 25.0014 22.0885C23.9539 22.0885 23.112 22.9635 23.112 24.0268C23.112 24.4108 23.2226 24.779 23.4226 25.0905C22.3664 25.6776 21.6776 26.8212 21.6776 28.0773V28.4463Z" fill="' + (color) + '" stroke="' + (colorCode || color) + '" stroke-width="0.4" stroke-linejoin="round"/><defs><linearGradient id="paint0_linear_8_180" x1="25.2513" y1="0.251263" x2="25.2513" y2="49.7487" gradientUnits="userSpaceOnUse"><stop stop-color="' + fillColor + '"/><stop offset="1" stop-color="' + color2 + '"/></linearGradient></defs></svg>';
    } else if (name === 'stickySubagent') {
      const fillColor = colorCode || '#59D0C9';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg">\n' +
        '<path d="M28.0797 46.9203L47.1716 27.8284C48.7337 26.2663 48.7337 23.7337 47.1716 22.1716L28.0797 3.07969C26.5176 1.51759 23.9849 1.51759 22.4228 3.07969L3.33095 22.1716C1.76885 23.7337 1.76885 26.2663 3.33095 27.8284L22.4228 46.9203C23.9849 48.4824 26.5176 48.4824 28.0797 46.9203Z" fill="url(#paint0_linear_19_258)" stroke="' + fillColor + '"/>\n' +
        '<path d="M17.4921 35C17.3879 34.9343 17.3041 34.8409 17.2502 34.7301C17.1964 34.6194 17.1745 34.4957 17.1872 34.3732C17.1872 33.1875 17.1872 32.0017 17.1872 30.799C17.1872 30.6127 17.1872 30.528 16.95 30.4771C16.1369 30.2908 15.2561 30.0537 14.5277 29.8504C14.155 29.7487 14.0534 29.5455 14.155 29.1728L17.9156 15.113C18.0341 14.6726 18.2035 14.5879 18.644 14.6895L24.2848 16.2141H24.3865C24.3956 16.1694 24.3956 16.1233 24.3865 16.0786C24.4939 15.6825 24.7092 15.3239 25.0082 15.0428C25.3073 14.7617 25.6784 14.569 26.0804 14.4862C26.1652 14.454 26.2367 14.3944 26.2837 14.3168C26.4297 13.8688 26.7281 13.486 27.127 13.2351C27.5259 12.9841 28.0002 12.8809 28.4673 12.9433C28.9344 13.0057 29.3649 13.2299 29.6839 13.5767C30.003 13.9236 30.1904 14.3713 30.2137 14.842C30.277 15.2871 30.1897 15.7406 29.9656 16.1304C29.7415 16.5203 29.3936 16.824 28.9771 16.9933C28.7399 16.9933 28.8077 17.2643 28.723 17.4337L29.1295 17.5523L31.7721 18.2299C32.2125 18.3485 32.3142 18.5178 32.1956 18.9413C32.0296 19.4904 31.9496 20.0618 31.9584 20.6353C31.9584 25.209 31.9584 29.7826 31.9584 34.3563C31.9719 34.4765 31.9502 34.5981 31.8961 34.7063C31.842 34.8145 31.7578 34.9047 31.6535 34.9661L17.4921 35ZM18.6948 15.6042L15.0697 29.1559L24.9793 31.7815C24.974 31.7365 24.974 31.691 24.9793 31.646C25.1657 30.9515 25.352 30.2739 25.5214 29.5963C25.623 29.2575 25.8094 29.1389 26.1482 29.2406L27.3848 29.5624L28.3503 29.8165L31.3655 18.9922H31.2808L28.4011 18.2299C28.2656 18.2299 28.2148 18.2299 28.1301 18.3315C27.8387 18.6228 27.467 18.8204 27.0625 18.8989C26.658 18.9774 26.2394 18.9332 25.8602 18.7719C25.7863 18.7223 25.703 18.6881 25.6155 18.6714C25.528 18.6547 25.438 18.6559 25.351 18.6749C25.264 18.6939 25.1817 18.7303 25.1091 18.7819C25.0365 18.8335 24.9751 18.8993 24.9285 18.9752C24.8919 19.0181 24.8465 19.0525 24.7953 19.0762C24.7441 19.0998 24.6884 19.112 24.6321 19.112C24.5757 19.112 24.52 19.0998 24.4688 19.0762C24.4177 19.0525 24.3722 19.0181 24.3356 18.9752C24.2892 18.9355 24.2518 18.8861 24.2262 18.8305C24.2006 18.775 24.1874 18.7145 24.1874 18.6534C24.1874 18.5922 24.2006 18.5317 24.2262 18.4762C24.2518 18.4206 24.2892 18.3713 24.3356 18.3315L24.7422 17.9588C24.6406 17.7048 24.5559 17.4845 24.4542 17.2813C24.4156 17.1994 24.3498 17.1335 24.2679 17.0949L20.4057 16.0616L18.6948 15.6042ZM18.068 30.8498V34.2377H31.0945V23.1423C31.0594 23.2011 31.031 23.2636 31.0098 23.3287C30.4 25.6494 29.7732 27.9701 29.1465 30.2908C29.1265 30.3871 29.0859 30.4778 29.0274 30.5568C28.9689 30.6358 28.8939 30.7011 28.8077 30.7482C27.7405 31.358 26.6733 31.9678 25.623 32.5946C25.5347 32.6323 25.4396 32.6518 25.3435 32.6518C25.2475 32.6518 25.1524 32.6323 25.064 32.5946L19.9822 31.2055L18.068 30.8498ZM28.2317 16.2988C28.5153 16.2644 28.7765 16.1274 28.966 15.9137C29.1555 15.6999 29.2601 15.4241 29.2601 15.1384C29.2601 14.8527 29.1555 14.577 28.966 14.3632C28.7765 14.1494 28.5153 14.0124 28.2317 13.9781C28.0676 13.9582 27.9011 13.9734 27.7432 14.0226C27.5854 14.0718 27.4398 14.154 27.316 14.2637C27.1923 14.3733 27.0932 14.508 27.0254 14.6588C26.9575 14.8096 26.9224 14.9731 26.9224 15.1384C26.9224 15.3038 26.9575 15.4672 27.0254 15.618C27.0932 15.7688 27.1923 15.9035 27.316 16.0131C27.4398 16.1228 27.5854 16.205 27.7432 16.2542C27.9011 16.3035 28.0676 16.3186 28.2317 16.2988V16.2988ZM27.9776 17.0949C27.5563 17.0189 27.1683 16.8159 26.8655 16.5131C26.5627 16.2104 26.3597 15.8223 26.2837 15.401C26.0024 15.4864 25.7571 15.6621 25.5856 15.901C25.4141 16.1398 25.3261 16.4284 25.3351 16.7223C25.3643 17.0292 25.4961 17.3173 25.7091 17.5402C25.9222 17.7631 26.2041 17.9077 26.5094 17.9508C26.8147 17.9938 27.1256 17.9328 27.392 17.7775C27.6583 17.6223 27.8647 17.3818 27.9776 17.0949V17.0949ZM26.0465 31.3919L27.6558 30.4602L26.2837 30.0875L26.0465 31.3919Z" fill="' + color + '"/>\n' +
        '<path d="M28.4181 22.9899C28.4232 23.0589 28.4106 23.1281 28.3815 23.1909C28.3524 23.2537 28.3077 23.3081 28.2518 23.3488C28.1958 23.3895 28.1303 23.4153 28.0616 23.4236C27.9929 23.4319 27.9232 23.4226 27.8591 23.3964L25.3859 22.7358L19.5079 21.1604C19.2538 21.1604 19.1352 20.9571 19.1352 20.7369C19.1238 20.6479 19.145 20.5577 19.1948 20.483C19.2446 20.4083 19.3197 20.3541 19.4062 20.3304C19.4993 20.2967 19.6012 20.2967 19.6942 20.3304L27.9776 22.5495C28.2995 22.6341 28.4181 22.7697 28.4181 22.9899Z" fill="' + color + '"/>\n' +
        '<path d="M19.0674 21.9396L19.8805 22.1598L27.5203 24.1926H27.7235C27.8314 24.2263 27.9214 24.3014 27.9738 24.4015C28.0262 24.5015 28.0367 24.6183 28.003 24.7262C27.9694 24.834 27.8942 24.924 27.7941 24.9764C27.6941 25.0288 27.5773 25.0394 27.4694 25.0057L26.0127 24.6161L19.0844 22.7527C18.8811 22.7527 18.6948 22.6341 18.6948 22.4309C18.6897 22.2808 18.7311 22.1329 18.8134 22.0074C18.8134 22.0074 18.9827 21.9904 19.0674 21.9396Z" fill="' + color + '"/>\n' +
        '<path d="M21.439 24.633C21.4444 24.7037 21.4326 24.7747 21.4047 24.8399C21.3768 24.9051 21.3336 24.9625 21.2787 25.0074C21.2238 25.0524 21.1589 25.0833 21.0895 25.0978C21.0201 25.1122 20.9482 25.1097 20.88 25.0904C20.6089 25.0904 20.3549 24.9549 20.1008 24.8871L18.5931 24.4806C18.5281 24.4755 18.4649 24.456 18.4083 24.4235C18.3517 24.391 18.303 24.3464 18.2658 24.2928C18.2285 24.2392 18.2037 24.178 18.193 24.1136C18.1823 24.0492 18.1861 23.9832 18.204 23.9205C18.2219 23.8577 18.2536 23.7997 18.2967 23.7507C18.3398 23.7017 18.3932 23.6629 18.4531 23.637C18.5131 23.6112 18.578 23.599 18.6432 23.6013C18.7085 23.6037 18.7724 23.6205 18.8303 23.6505L20.6428 24.1418L21.1341 24.2773C21.2143 24.3 21.286 24.3459 21.3402 24.4091C21.3944 24.4724 21.4288 24.5503 21.439 24.633V24.633Z" fill="' + color + '"/>\n' +
        '<path d="M22.4554 25.192C22.455 25.0808 22.4967 24.9736 22.5722 24.892C22.6476 24.8103 22.7511 24.7601 22.8619 24.7516C22.9258 24.7389 22.9917 24.7405 23.0549 24.7563C23.118 24.7721 23.1769 24.8018 23.2273 24.8431C23.2776 24.8844 23.3182 24.9363 23.346 24.9952C23.3738 25.0541 23.3883 25.1184 23.3883 25.1835C23.3883 25.2487 23.3738 25.313 23.346 25.3718C23.3182 25.4307 23.2776 25.4827 23.2273 25.524C23.1769 25.5653 23.118 25.5949 23.0549 25.6108C22.9917 25.6266 22.9258 25.6282 22.8619 25.6155C22.7539 25.6072 22.6528 25.5595 22.5778 25.4814C22.5028 25.4032 22.4592 25.3002 22.4554 25.192V25.192Z" fill="' + color + '"/>\n' +
        '<defs>\n' +
        '<linearGradient id="paint0_linear_19_258" x1="25.2513" y1="0.251263" x2="25.2513" y2="49.7487" gradientUnits="userSpaceOnUse">\n' +
        '<stop stop-color="' + fillColor + '"/>\n' +
        '<stop offset="1" stop-color="' + color2 + '"/>\n' +
        '</linearGradient>\n' +
        '</defs>\n' +
        '</svg>';
    } else if (name === 'closeStickySubagent') {
      const fillColor = colorCode || '#59D0C9';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg">\n' +
        '<path d="M28.0797 46.9203L47.1716 27.8284C48.7337 26.2663 48.7337 23.7337 47.1716 22.1716L28.0797 3.07969C26.5176 1.51759 23.9849 1.51759 22.4228 3.07969L3.33095 22.1716C1.76885 23.7337 1.76885 26.2663 3.33095 27.8284L22.4228 46.9203C23.9849 48.4824 26.5176 48.4824 28.0797 46.9203Z" fill="url(#paint0_linear_18_245)" stroke="' + fillColor + '"/>\n' +
        '<path d="M29.9738 34.8784C26.2013 34.8784 22.4178 34.8784 18.6452 34.8784C18.6343 34.8664 18.6125 34.8543 18.6016 34.8423C17.6857 34.7097 16.7917 33.7818 16.7917 32.4079C16.8026 27.8165 16.7917 23.213 16.8026 18.6215C16.8026 18.4166 16.8135 18.1997 16.8571 17.9948C17.0861 16.8982 17.9147 16.1872 18.9614 16.1751C20.1717 16.1631 21.3711 16.1751 22.5814 16.1751C22.6577 16.1751 22.7231 16.1751 22.7885 16.1751C23.1483 14.8857 23.9007 14.0782 25.1109 14.0059C26.4957 13.9216 27.3679 14.7411 27.7932 16.1751C27.8586 16.1751 27.924 16.1751 28.0003 16.1751C29.1779 16.1751 30.3555 16.1751 31.5221 16.1751C31.6748 16.1751 31.8165 16.1751 31.9583 16.1992C33.0486 16.3921 33.7682 17.3561 33.7682 18.5733C33.7682 22.502 33.7682 26.4306 33.7682 30.3593C33.7682 30.6485 33.6919 30.8654 33.5065 31.0703C32.4598 32.2151 31.424 33.36 30.3773 34.5048C30.2682 34.6615 30.1156 34.7579 29.9738 34.8784ZM22.7994 17.4164C22.7231 17.4164 22.6686 17.4164 22.6141 17.4164C21.4147 17.4164 20.2153 17.4164 19.016 17.4164C18.3181 17.4164 17.9038 17.8743 17.9038 18.6456C17.9038 23.2371 17.9038 27.8406 17.9038 32.432C17.9038 33.2033 18.3181 33.6613 19.016 33.6613C22.3633 33.6613 25.7215 33.6613 29.0689 33.6613C29.1343 33.6613 29.1997 33.6613 29.276 33.6613C29.276 33.5648 29.276 33.4925 29.276 33.4202C29.276 32.5044 29.276 31.6005 29.276 30.6846C29.276 30.1664 29.4832 29.9375 29.952 29.9375C30.7807 29.9375 31.6093 29.9375 32.438 29.9375C32.5143 29.9375 32.5797 29.9375 32.667 29.9375C32.667 29.8411 32.667 29.7688 32.667 29.7085C32.667 26.0209 32.667 22.3453 32.667 18.6577C32.667 17.8743 32.2635 17.4284 31.5439 17.4284C30.3555 17.4284 29.1561 17.4284 27.9676 17.4284C27.815 17.4284 27.7605 17.4646 27.7168 17.6333C27.2262 19.441 25.1982 20.1881 23.7916 19.0674C23.2792 18.6577 22.963 18.1033 22.7994 17.4164ZM25.2854 18.3805C26.0813 18.3805 26.7246 17.6695 26.7246 16.8018C26.7246 15.9341 26.0813 15.2231 25.2963 15.2231C24.5004 15.211 23.8461 15.9341 23.8461 16.8018C23.8461 17.6695 24.5004 18.3805 25.2854 18.3805ZM30.3991 31.1667C30.3991 31.709 30.3991 32.2272 30.3991 32.7213C30.8679 32.2031 31.3368 31.6849 31.7947 31.1667C31.3477 31.1667 30.8788 31.1667 30.3991 31.1667Z" fill="' + color + '"/>\n' +
        '<path d="M25.4952 21C27.0976 21 28.6891 21 30.2915 21C30.3678 21 30.455 21 30.5313 21.0098C30.8038 21.049 31 21.2549 31 21.5098C31 21.7549 30.7929 21.9608 30.5095 21.9902C30.455 22 30.4005 22 30.346 22C27.1194 22 23.8928 22 20.6662 22C20.4155 22 20.1975 21.951 20.0776 21.7353C19.8814 21.4314 20.0776 21.0784 20.4373 21.0098C20.5245 21 20.6117 21 20.6989 21C22.2904 21 23.8928 21 25.4952 21Z" fill="' + color + '"/>\n' +
        '<path d="M25.492 24C23.8919 24 22.3028 24 20.7028 24C20.5613 24 20.4089 23.9802 20.2783 23.9208C20.0715 23.8416 19.9735 23.6238 20.0062 23.4356C20.0388 23.2376 20.2021 23.0594 20.4307 23.0198C20.5177 23 20.6048 23 20.6919 23C23.9028 23 27.1137 23 30.3247 23C30.4118 23 30.4988 23 30.5859 23.0198C30.8362 23.0693 31.0104 23.2871 30.9995 23.5248C30.9886 23.7525 30.8036 23.9505 30.5533 23.9901C30.4662 24 30.3682 24 30.2811 24C28.6702 24 27.0811 24 25.492 24Z" fill="' + color + '"/>\n' +
        '<path d="M23.4875 26C22.5351 26 21.5728 26 20.6203 26C20.4914 26 20.3624 25.9804 20.2533 25.9216C20.0747 25.8431 19.9755 25.6275 20.0052 25.4314C20.035 25.2353 20.1838 25.0588 20.3922 25.0196C20.4616 25 20.541 25 20.6104 25C22.545 25 24.4697 25 26.4043 25C26.4737 25 26.5531 25 26.6226 25.0196C26.8507 25.0686 27.0095 25.2843 26.9996 25.5196C26.9896 25.7451 26.821 25.9412 26.5928 25.9804C26.5134 25.9902 26.4341 25.9902 26.3547 25.9902C25.3924 26 24.4399 26 23.4875 26Z" fill="' + color + '"/>\n' +
        '<defs>\n' +
        '<linearGradient id="paint0_linear_18_245" x1="25.2513" y1="0.251263" x2="25.2513" y2="49.7487" gradientUnits="userSpaceOnUse">\n' +
        '<stop stop-color="' + fillColor + '"/>\n' +
        '<stop offset="1" stop-color="' + color2 + '"/>\n' +
        '</linearGradient>\n' +
        '</defs>\n' +
        '</svg>';
    } else if (name === 'options') {
      const fillColor = colorCode || '#B0BEC5';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg">\n' +
        '<path d="M28.0797 46.669L47.1716 27.5771C48.7337 26.015 48.7337 23.4824 47.1716 21.9203L28.0797 2.82841C26.5176 1.26631 23.9849 1.26631 22.4228 2.82841L3.33095 21.9203C1.76885 23.4824 1.76885 26.015 3.33095 27.5771L22.4228 46.669C23.9849 48.2311 26.5176 48.2311 28.0797 46.669Z" fill="url(#paint0_linear_6_158)" stroke="' + fillColor + '"/>\n' +
        '<path d="M28.9394 15.0712C27.8946 15.3087 26.9576 16.0293 26.411 17.0151C26.1284 17.5219 25.8904 18.3771 25.8904 18.872V19.0739H26.4482H27.0059V18.9353C27.0059 18.6701 27.1249 18.1831 27.2625 17.8663C27.7272 16.8211 28.6531 16.1837 29.709 16.1837C30.1627 16.1837 30.5159 16.2708 30.9286 16.4806C31.4715 16.7578 31.9362 17.2527 32.1891 17.8188C32.4084 18.3137 32.4047 18.3216 32.0329 18.0128L31.6983 17.7317L31.3636 18.195C31.1777 18.4483 31.0364 18.6701 31.0439 18.6859C31.0513 18.6978 31.5012 19.0778 32.0441 19.5252L33.0257 20.3408L33.9664 19.5648C34.4832 19.1372 34.9331 18.7611 34.9703 18.7255C35.0261 18.6621 35.0075 18.6265 34.7026 18.2108C34.5204 17.9653 34.3642 17.7594 34.3568 17.7555C34.3493 17.7515 34.1634 17.8941 33.9441 18.0762C33.721 18.2583 33.5388 18.4008 33.5351 18.3929C33.5313 18.385 33.4904 18.2227 33.4458 18.0247C33.0963 16.54 31.8879 15.3483 30.4341 15.0514C30.0548 14.9761 29.3298 14.9841 28.9394 15.0712Z" fill="' + color + '"/>\n' +
        '<path d="M16.0037 25.8124C16.0037 31.8304 16.0074 32.3371 16.0669 32.5787C16.2305 33.2359 16.7325 33.7664 17.3646 33.9406C17.5505 33.9921 18.4726 34 24.4106 34C31.2335 34 31.2483 34 31.4789 33.9169C31.925 33.7585 32.3155 33.3982 32.5125 32.9667C32.5943 32.7925 35 23.4844 35 23.3498C35 23.3261 34.2861 23.3102 33.1037 23.3102H31.2074V22.0037V20.6972H27.3926H23.5777L22.7485 20.0043L21.9157 19.3115H18.9597H16L16.0037 25.8124ZM22.3432 21.1802L23.1575 21.8651L26.6155 21.8849L30.0734 21.9047L30.0845 22.6055L30.092 23.3102H25.5409C21.2352 23.3102 20.9861 23.3142 20.9675 23.3775C20.9564 23.4171 20.4544 25.3888 19.8483 27.7643C19.246 30.1398 18.7254 32.1471 18.692 32.2263C18.5432 32.5866 18.2309 32.7925 17.8368 32.7925C17.6137 32.7925 17.5505 32.7766 17.4241 32.6856C17.3348 32.6222 17.2419 32.5114 17.1935 32.4084L17.1155 32.2342V26.3667V20.4992H19.3241H21.529L22.3432 21.1802ZM33.5499 24.5138C33.5499 24.5217 33.1 26.2955 32.5497 28.4532C31.9325 30.8762 31.5198 32.4282 31.4677 32.5153C31.4231 32.5945 31.3227 32.6895 31.2409 32.7331C31.0996 32.8122 30.9955 32.8122 25.3885 32.8122H19.681L19.7368 32.6697C19.7665 32.5905 20.2462 30.7535 20.7965 28.5839C21.3505 26.4103 21.8115 24.6049 21.8227 24.5653C21.8413 24.502 22.1536 24.498 27.6975 24.498C30.9174 24.498 33.5499 24.5059 33.5499 24.5138Z" fill="' + color + '"/>\n' +
        '<path d="M22.9902 31.0306V31.6245H26.3552H29.7202V31.0306V30.4368H26.3552H22.9902V31.0306Z" fill="' + color + '"/>\n' +
        '<defs>\n' +
        '<linearGradient id="paint0_linear_6_158" x1="25.2513" y1="-1.86563e-05" x2="25.2513" y2="49.4975" gradientUnits="userSpaceOnUse">\n' +
        '<stop stop-color="' + fillColor + '"/>\n' +
        '<stop offset="1" stop-color="' + color2 + '"/>\n' +
        '</linearGradient>\n' +
        '</defs>\n' +
        '</svg>';
    } else if (name === 'closeOptions') {
      const fillColor = colorCode || '#B0BEC5';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg">\n' +
        '<path d="M27.5771 46.669L46.669 27.5771C48.2311 26.015 48.2311 23.4824 46.669 21.9203L27.5771 2.82841C26.015 1.26631 23.4824 1.26631 21.9203 2.82841L2.82839 21.9203C1.26629 23.4824 1.26629 26.015 2.82839 27.5771L21.9203 46.669C23.4824 48.2311 26.015 48.2311 27.5771 46.669Z" fill="url(#paint0_linear_6_159)" stroke="' + fillColor + '"/>\n' +
        '<path d="M32.9264 17.263C33.6875 18.0172 34.1016 19.1243 34.0442 20.2501C34.016 20.8296 33.7657 21.6813 33.5039 22.1013L33.3971 22.2726L32.9238 21.9777L32.4504 21.6827L32.5237 21.5651C32.664 21.34 32.8206 20.8638 32.8713 20.5222C33.0297 19.3893 32.581 18.3587 31.6848 17.8002C31.2998 17.5603 30.954 17.4474 30.4927 17.4072C29.8854 17.3553 29.2292 17.5296 28.7152 17.8764C28.2673 18.1804 28.2663 18.189 28.7451 18.1236L29.1778 18.062L29.2168 18.6321C29.2406 18.9455 29.2433 19.2084 29.2286 19.2179C29.216 19.224 28.6332 19.3087 27.9358 19.4013L26.6714 19.5743L26.2834 18.4182C26.0709 17.782 25.888 17.2249 25.8753 17.175C25.8614 17.0917 25.8961 17.0713 26.3747 16.8797C26.6591 16.7677 26.9006 16.6756 26.909 16.6762C26.9174 16.6767 26.9998 16.896 27.0896 17.1666C27.1827 17.4392 27.2619 17.6565 27.2692 17.6517C27.2766 17.647 27.3972 17.5308 27.5397 17.3864C28.6215 16.3112 30.2774 15.9389 31.6683 16.4557C32.0299 16.5925 32.6411 16.9826 32.9264 17.263Z" fill="' + color + '"/>\n' +
        '<path d="M15.5012 25.8124C15.5012 31.8304 15.5049 32.3371 15.5644 32.5787C15.728 33.2359 16.2299 33.7664 16.862 33.9406C17.0479 33.9921 17.97 34 23.908 34C30.7309 34 30.7458 34 30.9763 33.9169C31.4225 33.7585 31.8129 33.3982 32.01 32.9667C32.0918 32.7925 34.4974 23.4844 34.4974 23.3498C34.4974 23.3261 33.7835 23.3102 32.6012 23.3102H30.7049V22.0037V20.6972H26.89H23.0751L22.246 20.0043L21.4131 19.3115H18.4571H15.4974L15.5012 25.8124ZM21.8407 21.1802L22.655 21.8651L26.1129 21.8849L29.5708 21.9047L29.582 22.6055L29.5894 23.3102H25.0383C20.7327 23.3102 20.4835 23.3142 20.465 23.3775C20.4538 23.4171 19.9518 25.3888 19.3458 27.7643C18.7434 30.1398 18.2229 32.1471 18.1894 32.2263C18.0407 32.5866 17.7284 32.7925 17.3342 32.7925C17.1111 32.7925 17.0479 32.7766 16.9215 32.6856C16.8323 32.6222 16.7393 32.5114 16.691 32.4084L16.6129 32.2342V26.3667V20.4992H18.8215H21.0264L21.8407 21.1802ZM33.0473 24.5138C33.0473 24.5217 32.5974 26.2955 32.0471 28.4532C31.4299 30.8762 31.0172 32.4282 30.9651 32.5153C30.9205 32.5945 30.8201 32.6895 30.7383 32.7331C30.597 32.8122 30.4929 32.8122 24.8859 32.8122H19.1785L19.2342 32.6697C19.264 32.5905 19.7436 30.7535 20.2939 28.5839C20.8479 26.4103 21.309 24.6049 21.3201 24.5653C21.3387 24.502 21.6511 24.498 27.1949 24.498C30.4149 24.498 33.0473 24.5059 33.0473 24.5138Z" fill="' + color + '"/>\n' +
        '<path d="M22.4877 31.0306V31.6245H25.8526H29.2176V31.0306V30.4368H25.8526H22.4877V31.0306Z" fill="' + color + '"/>\n' +
        '<defs>\n' +
        '<linearGradient id="paint0_linear_6_159" x1="24.7487" y1="-1.86563e-05" x2="24.7487" y2="49.4975" gradientUnits="userSpaceOnUse">\n' +
        '<stop stop-color="' + fillColor + '"/>\n' +
        '<stop offset="1" stop-color="' + color2 + '"/>\n' +
        '</linearGradient>\n' +
        '</defs>\n' +
        '</svg>';
    } else if (name === 'segment') {
      if (graph) {
        const segStyle: any = {};
        segStyle.opacity = 0;
        segStyle.strokeColor = 'none';
        segStyle.fillColor = 'none';
        segStyle.noLabel = 1;
        segStyle.foldable = 0;
        graph.getStylesheet().putCellStyle(name, segStyle);
        return null;
      } else {
        return 'opacity=0;strokeColor=none;fillColor=none;noLabel=1;foldable=0;';
      }
    } else if (name === 'closeSegment') {
      if (graph) {
        const closeStyle: any = {};
        closeStyle.opacity = 0;
        closeStyle.strokeColor = 'none';
        closeStyle.fillColor = 'none';
        closeStyle.noLabel = 1;
        closeStyle.foldable = 0;
        graph.getStylesheet().putCellStyle(name, closeStyle);
        return null;
      } else {
        return 'opacity=0;strokeColor=none;fillColor=none;noLabel=1;foldable=0;';
      }
    } else if (name === 'admissionTime') {
      const fillColor = colorCode || '#ffd96a';

      svg = `<svg width="50" height="50" viewBox="0 0 37.5 37.5" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="c"><path d="m1.3047 1.3047h34.695v34.695h-34.695z"/></clipPath>
    <clipPath id="f"><path d="m20.746 2.2422 14.316 14.316c0.55469 0.55469 0.86719 1.3086 0.86719 2.0938s-0.3125 1.5391-0.86719 2.0938l-14.316 14.316c-0.55469 0.55469-1.3086 0.86719-2.0938 0.86719s-1.5391-0.3125-2.0938-0.86719l-14.316-14.316c-0.55469-0.55469-0.86719-1.3086-0.86719-2.0938s0.3125-1.5391 0.86719-2.0938l14.316-14.316c0.55469-0.55469 1.3086-0.86719 2.0938-0.86719s1.5391 0.3125 2.0938 0.86719z"/></clipPath>
    <clipPath id="b"><path d="m0.375 0.375h34.555v34.555h-34.555z"/></clipPath>
    <clipPath id="d"><path d="m19.746 1.2422 14.316 14.316c0.55469 0.55469 0.86719 1.3086 0.86719 2.0938s-0.3125 1.5391-0.86719 2.0938l-14.316 14.316c-0.55469 0.55469-1.3086 0.86719-2.0938 0.86719s-1.5391-0.3125-2.0938-0.86719l-14.316-14.316c-0.55469-0.55469-0.86719-1.3086-0.86719-2.0938s0.3125-1.5391 0.86719-2.0938l14.316-14.316c0.55469-0.55469 1.3086-0.86719 2.0938-0.86719s1.5391 0.3125 2.0938 0.86719z"/></clipPath>
    <linearGradient id="e" x1="128" x2="128" y1="8.4831" y2="247.52" gradientTransform="matrix(.14456 0 0 .14456 -.85197 -.85197)" gradientUnits="userSpaceOnUse">
      <stop stop-color="${fillColor}" offset="0"/>
      <stop stop-color="${color2}" offset="1"/>
    </linearGradient>
    <clipPath id="a"><rect width="35" height="35"/></clipPath>
  </defs>

  <g clip-path="url(#c)">
    <g clip-path="url(#f)">
      <g transform="translate(1 1)">
        <g clip-path="url(#a)">
          <g clip-path="url(#b)">
            <g clip-path="url(#d)">
              <path d="m0.375 0.375v34.555h34.555v-34.555z" fill="url(#e)"/>
            </g>
          </g>
        </g>
      </g>
      <path transform="matrix(.74013 0 0 .74013 .14803 .14803)" d="m27.83 2.8294 19.343 19.343c0.74944 0.74944 1.1717 1.7681 1.1717 2.8289 0 1.0608-0.42222 2.0794-1.1717 2.8289l-19.343 19.343c-0.74944 0.74944-1.7681 1.1717-2.8289 1.1717s-2.0794-0.42222-2.8289-1.1717l-19.343-19.343c-0.74944-0.74944-1.1717-1.7681-1.1717-2.8289 0-1.0608 0.42222-2.0794 1.1717-2.8289l19.343-19.343c0.74944-0.74944 1.7681-1.1717 2.8289-1.1717s2.0794 0.42222 2.8289 1.1717z" fill="none" stroke="${fillColor}" stroke-width="2"/>
    </g>
  </g>
<g transform="scale(0.9)" transform-origin="center">
  <path d="m23.941 24.816c0.25 0.21094 0.28125 0.58203 0.054688 0.81641-1.0195 1.0547-2.3125 1.8164-3.7344 2.2031-1.6172 0.43359-3.3281 0.35937-4.8984-0.21094-1.5742-0.57031-2.9336-1.6094-3.8945-2.9805-0.96094-1.3711-1.4766-3-1.4766-4.6758-0.003907-1.6719 0.51172-3.3047 1.4688-4.6758 0.95703-1.3711 2.3164-2.4141 3.8867-2.9883 1.5703-0.57422 3.2812-0.64844 4.8984-0.21875 1.4258 0.38281 2.7188 1.1406 3.7422 2.1953 0.22656 0.23438 0.19141 0.60547-0.058593 0.81641-0.24609 0.20703-0.61719 0.17578-0.84766-0.054687-0.86719-0.87109-1.9492-1.5-3.1406-1.8164-1.3828-0.37109-2.8438-0.30469-4.1914 0.1875-1.3438 0.48828-2.5039 1.3828-3.3242 2.5547-0.82031 1.1719-1.2578 2.5703-1.2578 4 0.003906 1.4297 0.44531 2.8281 1.2656 4 0.82422 1.1719 1.9844 2.0586 3.332 2.5469 1.3438 0.48828 2.8047 0.55078 4.1875 0.17969 1.1914-0.32031 2.2734-0.94922 3.1367-1.8203 0.23047-0.23047 0.60156-0.26562 0.85156-0.058594z" fill="${color}"/>
  <path d="m16.512 16.457c0-0.35938 0.28906-0.64844 0.64453-0.64844 0.35938 0 0.64844 0.28906 0.64844 0.64844v3.0586l2.2695 2.4297c0.24219 0.26172 0.23047 0.67188-0.03125 0.91406s-0.67188 0.23047-0.91406-0.03125l-2.3984-2.5664c-0.13672-0.14453-0.21484-0.33594-0.21875-0.53906z" fill="${color}"/>
  <path d="m16.781 8.8789h2.7188c0.19531 0 0.36328 0.070313 0.50391 0.21094 0.13672 0.13672 0.20703 0.30469 0.20703 0.50391 0 0.19531-0.070313 0.36328-0.20703 0.50391-0.14062 0.13672-0.30859 0.20703-0.50391 0.20703h-2.7188c-0.19531 0-0.36328-0.070313-0.5-0.20703-0.14062-0.14062-0.21094-0.30859-0.21094-0.50391 0-0.19922 0.070313-0.36719 0.21094-0.50391 0.13672-0.14062 0.30469-0.21094 0.5-0.21094z" fill="${color}"/>
  <path d="m24.93 22.609c-0.24609 0.26172-0.65625 0.26953-0.91797 0.023437l-2.1523-2.0508c-0.039063-0.039062-0.070313-0.074219-0.10156-0.11719-0.11719-0.11719-0.1875-0.27734-0.1875-0.45703 0-0.12891 0.039063-0.24609 0.10156-0.34766 0.042969-0.097656 0.10547-0.1875 0.1875-0.26562l2.1523-2.0547c0.26172-0.24609 0.67188-0.23438 0.91797 0.023437 0.24609 0.25781 0.23437 0.66797-0.023438 0.91406l-1.1367 1.082h3.3867c0.35547 0 0.64453 0.29297 0.64453 0.64844 0 0.35938-0.28906 0.64844-0.64453 0.64844h-3.3438l1.0938 1.0391c0.25781 0.24609 0.26953 0.65625 0.023438 0.91406z" fill="${color}"/>
  </g>
   </svg>`;
    } else if (name === 'closeAdmissionTime') {
      const fillColor = colorCode || '#ffd96a';

      svg = `<svg width="50" height="50" viewBox="0 0 37.5 37.5" xmlns="http://www.w3.org/2000/svg">
    <defs>
    <clipPath id="f">
    <path d="m1.1562 1.1562h34.695v34.695h-34.695z"/>
    </clipPath>
    <clipPath id="e">
    <path d="m20.598 2.0938 14.316 14.316c0.55469 0.55469 0.86719 1.3086 0.86719 2.0938s-0.3125 1.5391-0.86719 2.0938l-14.316 14.316c-0.55469 0.55469-1.3086 0.86719-2.0938 0.86719s-1.5391-0.3125-2.0938-0.86719l-14.316-14.316c-0.55469-0.55469-0.86719-1.3086-0.86719-2.0938s0.3125-1.5391 0.86719-2.0938l14.316-14.316c0.55469-0.55469 1.3086-0.86719 2.0938-0.86719s1.5391 0.3125 2.0938 0.86719z"/>
    </clipPath>
    <clipPath id="a">
    <path d="m0.22656 0.22656h34.555v34.555h-34.555z"/>
    </clipPath>
    <clipPath id="b">
    <path d="m19.598 1.0938 14.316 14.316c0.55469 0.55469 0.86719 1.3086 0.86719 2.0938s-0.3125 1.5391-0.86719 2.0938l-14.316 14.316c-0.55469 0.55469-1.3086 0.86719-2.0938 0.86719s-1.5391-0.3125-2.0938-0.86719l-14.316-14.316c-0.55469-0.55469-0.86719-1.3086-0.86719-2.0938s0.3125-1.5391 0.86719-2.0938l14.316-14.316c0.55469-0.55469 1.3086-0.86719 2.0938-0.86719s1.5391 0.3125 2.0938 0.86719z"/>
    </clipPath>
    <linearGradient id="c" x1="128" x2="128" y1="8.4831" y2="247.52" gradientTransform="matrix(.14456 0 0 .14456 -1 -1)" gradientUnits="userSpaceOnUse">
    <stop stop-color="${fillColor}" offset="0"/>
    <stop stop-color="${color2}" offset="1"/>
    </linearGradient>
    <clipPath id="d">
    <rect width="35" height="35"/>
    </clipPath>
    </defs>
    <g clip-path="url(#f)">
    <g clip-path="url(#e)">
    <g transform="translate(1 1)">
    <g clip-path="url(#d)">
    <g clip-path="url(#a)">
    <g clip-path="url(#b)">
    <path d="m0.22656 0.22656v34.555h34.555v-34.555z" fill="url(#c)"/>
    </g>
    </g>
    </g>
    </g>
    <path transform="matrix(.74013 0 0 .74013 5e-7 -1.3147e-14)" d="m27.83 2.8289 19.343 19.343c0.74944 0.74944 1.1717 1.7681 1.1717 2.8289s-0.42222 2.0794-1.1717 2.8289l-19.343 19.343c-0.74944 0.74944-1.7681 1.1717-2.8289 1.1717-1.0608 0-2.0794-0.42222-2.8289-1.1717l-19.343-19.343c-0.74944-0.74944-1.1717-1.7681-1.1717-2.8289s0.42222-2.0794 1.1717-2.8289l19.343-19.343c0.74944-0.74944 1.7681-1.1717 2.8289-1.1717 1.0608 0 2.0794 0.42222 2.8289 1.1717z" fill="none" stroke="${fillColor}" stroke-width="2"/>
    </g>
    </g>
  <g transform="scale(0.9)" transform-origin="center">
    <path d="m24.184 24.91c0.25391 0.21094 0.28906 0.58984 0.058594 0.82812-1.0352 1.0703-2.3438 1.8438-3.793 2.2344-1.6367 0.4375-3.3711 0.36719-4.9688-0.21484-1.5938-0.57812-2.9727-1.6328-3.9492-3.0234-0.97266-1.3867-1.4961-3.043-1.5-4.7422 0-1.6953 0.51953-3.3516 1.4922-4.7461 0.97266-1.3906 2.3477-2.4492 3.9453-3.0312 1.5938-0.58203 3.3281-0.65625 4.9688-0.21875 1.4453 0.38672 2.7578 1.1562 3.793 2.2227 0.23047 0.23828 0.19922 0.61719-0.054688 0.82812-0.25391 0.21484-0.62891 0.17969-0.86328-0.054687-0.875-0.88281-1.9766-1.5195-3.1836-1.8398-1.4023-0.375-2.8867-0.30859-4.25 0.1875-1.3672 0.49609-2.543 1.4023-3.375 2.5938-0.83203 1.1875-1.2773 2.6055-1.2773 4.0586 0.003907 1.4531 0.44922 2.8672 1.2852 4.0547 0.83203 1.1914 2.0117 2.0938 3.3789 2.5898 1.3633 0.49219 2.8477 0.55859 4.25 0.17969 1.207-0.32422 2.3047-0.96484 3.1836-1.8477 0.23047-0.23438 0.60547-0.26953 0.85938-0.058594z" fill="${color}"/>
    <path d="m16.922 8.7422h2.7578c0.19922 0 0.37109 0.070312 0.51172 0.21094s0.21094 0.3125 0.21094 0.51172c0 0.19922-0.070313 0.36719-0.21094 0.51172-0.14062 0.14063-0.3125 0.21094-0.51172 0.21094h-2.7578c-0.19922 0-0.36719-0.070312-0.50781-0.21094-0.14062-0.14453-0.21094-0.3125-0.21094-0.51172 0-0.19922 0.070313-0.37109 0.21094-0.51172 0.14063-0.14062 0.30859-0.21094 0.50781-0.21094z" fill="${color}"/>
    <path d="m24.695 17.348c0.25-0.26562 0.66797-0.27344 0.92969-0.023437l2.1836 2.082c0.039062 0.039062 0.074218 0.078125 0.10156 0.11719 0.11719 0.11719 0.19141 0.28125 0.19141 0.46484 0 0.12891-0.039062 0.25-0.10156 0.35156-0.042969 0.097656-0.10547 0.19141-0.19141 0.26953l-2.1836 2.0859c-0.26172 0.25-0.67969 0.23828-0.92969-0.023437s-0.23828-0.67969 0.023438-0.92969l1.1562-1.0977h-3.4375c-0.36328 0-0.65625-0.29297-0.65625-0.65625s0.29297-0.65625 0.65625-0.65625h3.3906l-1.1094-1.0586c-0.26172-0.25-0.27344-0.66406-0.023438-0.92578z" fill="${color}"/>
    <path d="m16.863 16.426c0-0.35938 0.29297-0.65625 0.65625-0.65625s0.65625 0.29688 0.65625 0.65625v3.1094l2.3008 2.4609c0.25 0.26562 0.23438 0.67969-0.03125 0.92578-0.26562 0.25-0.67969 0.23438-0.92578-0.03125l-2.4336-2.6016c-0.14063-0.14844-0.21875-0.34375-0.22266-0.54687z" fill="${color}"/>
    </g>
    </svg>`;
    } else if (name === 'finish') {
      svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" fill-rule="evenodd"><rect width="16.8" height="16.8" x="4" y="4" stroke="' + (colorCode || color) + '" stroke-width=".5" rx="1.92" transform="rotate(45 12.4 12.4)"/><polygon fill="' + (colorCode || color) + '" fill-rule="nonzero" stroke="' + color2 + '" stroke-width=".4" points="8.571 0 9.857 1.286 3.866 7.286 0 3.429 1.286 2.143 3.866 4.714" transform="translate(7 9)"/></g></svg>';
    } else if (name === 'fail') {
      svg = '<svg width="48px" height="48px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g ><g transform="translate(24.000000, 24.000000) rotate(90.000000) translate(-24.000000, -24.000000) translate(-2.000000, -2.000000)" stroke="' + (colorCode || color) + '"><rect id="Rectangle-33" transform="translate(25.955844, 26.044156) rotate(45.000000) translate(-25.955844, -26.044156) " x="8.45584412" y="8.54415588" width="35" height="35" rx="4"></rect></g><path d="M24.88275,23.82175 L31.42375,17.28075 C31.71675,16.98775 31.71675,16.51275 31.42375,16.21975 C31.13075,15.92675 30.65575,15.92675 30.36275,16.21975 L23.82175,22.76075 L17.28075,16.22075 C16.98775,15.92775 16.51275,15.92775 16.21975,16.22075 C15.92675,16.51375 15.92675,16.98875 16.21975,17.28175 L22.76075,23.82275 L16.22075,30.36275 C15.92775,30.65575 15.92775,31.13075 16.22075,31.42375 C16.36775,31.56975 16.55875,31.64375 16.75075,31.64375 C16.94275,31.64375 17.13475,31.57075 17.28075,31.42375 L23.82175,24.88275 L30.36275,31.42375 C30.50975,31.56975 30.70075,31.64375 30.89275,31.64375 C31.08475,31.64375 31.27675,31.57075 31.42275,31.42375 C31.71575,31.13075 31.71575,30.65575 31.42275,30.36275 L24.88275,23.82175 Z" id="Shape" fill="' + (colorCode || color) + '" fill-rule="nonzero"></path></g></g></svg>';
    } else if (name === 'break') {
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M27.5771 46.669L46.669 27.5771C48.2311 26.015 48.2311 23.4824 46.669 21.9203L27.5771 2.82841C26.015 1.26631 23.4824 1.26631 21.9203 2.82841L2.82839 21.9203C1.26629 23.4824 1.26629 26.015 2.82839 27.5771L21.9203 46.669C23.4824 48.2311 26.015 48.2311 27.5771 46.669Z" stroke="' + (colorCode || color) + '"/><path d="M26.7506 21.1899C26.454 21.4865 26.627 22.0549 26.7506 22.302L27.492 22.6728L32.3113 18.2242L32.682 17.1121C32.682 17.1121 32.4988 17.1165 32.3113 16.7414C31.9406 16 31.4463 16.6178 31.1991 16.7414L26.7506 21.1899Z" fill="' + (colorCode || color) + '"/>' +
        '<path d="M31.5582 16.0526C31.3984 16.0978 31.2663 16.2194 29.9074 17.5748L28.4304 19.0484L28.2392 18.9233C27.7318 18.5966 27.2036 18.4263 26.6961 18.4263C26.293 18.4263 26.0115 18.4958 25.6153 18.6835C25.0523 18.9545 24.7534 19.1978 23.6308 20.3204C23.0539 20.8938 22.55 21.4186 22.5083 21.4846C22.331 21.7766 22.4422 22.0303 22.9809 22.5585C23.3841 22.9547 23.5266 23.0486 23.7212 23.0486C23.954 23.0486 24.0757 22.9513 25.1287 21.9052C26.227 20.8174 26.2617 20.7896 26.571 20.7896H26.6822L26.4772 21.012C25.9663 21.5541 25.9733 21.999 26.4911 22.5203C26.9985 23.0277 27.4746 23.0416 28.0029 22.5655C28.1106 22.4682 28.2045 22.3882 28.2149 22.3882C28.2392 22.3882 28.1767 22.6941 28.1315 22.781C28.1106 22.8227 27.6241 23.3266 27.0541 23.9C26.4841 24.4735 26.0011 24.9879 25.9837 25.04C25.8794 25.3145 25.9872 25.53 26.4563 26.0096C26.6614 26.2147 26.8942 26.4162 26.9707 26.4545C27.1514 26.5414 27.3356 26.5414 27.5024 26.458C27.6588 26.3745 29.9596 24.0703 30.1125 23.8375C30.2828 23.5873 30.4218 23.2675 30.5017 22.9478C30.5643 22.701 30.5747 22.5829 30.5608 22.2006C30.5434 21.7105 30.4948 21.5229 30.3592 21.4499C30.2445 21.3873 30.0881 21.4395 30.0256 21.5576C29.9769 21.6515 29.9804 21.6862 30.0325 21.9017C30.1472 22.3778 30.0395 22.8991 29.7128 23.4204C29.4521 23.841 29.1011 24.2337 28.3921 24.9079C28.0307 25.252 27.631 25.6378 27.5059 25.7663C27.3808 25.8949 27.2592 26.0027 27.2314 26.0027C27.1792 26.0027 26.4668 25.3111 26.4668 25.2589C26.4668 25.2381 26.929 24.762 27.4885 24.1955C28.691 22.993 28.7084 22.9686 28.7084 22.4404C28.7084 22.2666 28.6945 22.072 28.6806 22.0025L28.6493 21.8808L29.7232 20.8417C31.7494 18.8816 32.5244 18.0718 32.8685 17.5574C33.0388 17.3037 33.0422 17.2898 33.0214 17.1126C32.9901 16.845 32.8893 16.6712 32.587 16.3723C32.368 16.1534 32.2881 16.0943 32.1317 16.0491C31.9058 15.9831 31.7876 15.9831 31.5582 16.0526ZM32.024 16.5635C32.1525 16.633 32.4028 16.911 32.4653 17.057C32.4931 17.123 32.507 17.2134 32.4966 17.2551C32.4827 17.3002 31.3393 18.4749 29.9491 19.8616L27.4225 22.3882H27.2731C27.1375 22.3882 27.0993 22.3674 26.9116 22.1867C26.6579 21.9503 26.5954 21.8218 26.6405 21.6549C26.6683 21.5646 27.2592 20.9494 29.1185 19.0936C30.46 17.7486 31.6069 16.6156 31.6625 16.5808C31.7876 16.5009 31.8919 16.4974 32.024 16.5635ZM27.2626 19.038C27.4955 19.1005 27.8396 19.2569 27.9612 19.3577L28.0481 19.4307L27.5789 19.8999L27.1097 20.3725L26.936 20.3169C26.6788 20.237 26.293 20.2648 26.0323 20.3864C25.8516 20.4663 25.6779 20.6262 24.7951 21.5055C24.2321 22.0685 23.756 22.5273 23.742 22.5273C23.7003 22.5273 22.9983 21.8635 22.974 21.8044C22.9497 21.7349 25.1426 19.528 25.4207 19.3403C25.9455 18.9893 26.6371 18.8781 27.2626 19.038Z" fill="' + (colorCode || color) + '"/>' +
        '<path d="M22.2797 28.003C22.5762 27.7064 22.4032 27.138 22.2797 26.8908L21.5382 26.5201L16.719 30.9686L16.3483 32.0808C16.3483 32.0808 16.5314 32.0764 16.719 32.4515C17.0897 33.1929 17.584 32.5751 17.8311 32.4515L22.2797 28.003Z" fill="' + (colorCode || color) + '"/>' +
        '<path d="M17.472 33.1403C17.6319 33.0951 17.764 32.9735 19.1228 31.6181L20.5999 30.1445L20.791 30.2696C21.2985 30.5963 21.8267 30.7666 22.3341 30.7666C22.7373 30.7666 23.0188 30.6971 23.415 30.5094C23.978 30.2383 24.2769 29.9951 25.3994 28.8725C25.9764 28.2991 26.4803 27.7743 26.522 27.7082C26.6992 27.4163 26.588 27.1626 26.0493 26.6343C25.6462 26.2381 25.5037 26.1443 25.3091 26.1443C25.0762 26.1443 24.9546 26.2416 23.9015 27.2877C22.8033 28.3755 22.7686 28.4033 22.4592 28.4033L22.348 28.4033L22.5531 28.1809C23.064 27.6387 23.057 27.1939 22.5392 26.6726C22.0318 26.1651 21.5556 26.1512 21.0274 26.6274C20.9196 26.7247 20.8258 26.8046 20.8154 26.8046C20.791 26.8046 20.8536 26.4988 20.8988 26.4119C20.9196 26.3702 21.4062 25.8663 21.9762 25.2928C22.5461 24.7194 23.0292 24.205 23.0466 24.1529C23.1508 23.8783 23.0431 23.6629 22.5739 23.1832C22.3689 22.9782 22.136 22.7766 22.0596 22.7384C21.8788 22.6515 21.6947 22.6515 21.5278 22.7349C21.3714 22.8183 19.0707 25.1225 18.9178 25.3554C18.7475 25.6056 18.6085 25.9253 18.5286 26.2451C18.466 26.4918 18.4556 26.61 18.4695 26.9923C18.4868 27.4823 18.5355 27.67 18.671 27.743C18.7857 27.8055 18.9421 27.7534 19.0047 27.6352C19.0533 27.5414 19.0499 27.5067 18.9977 27.2912C18.883 26.8151 18.9908 26.2937 19.3175 25.7724C19.5781 25.3519 19.9291 24.9592 20.6381 24.285C20.9996 23.9409 21.3992 23.5551 21.5244 23.4265C21.6495 23.2979 21.7711 23.1902 21.7989 23.1902C21.851 23.1902 22.5635 23.8818 22.5635 23.9339C22.5635 23.9548 22.1013 24.4309 21.5417 24.9974C20.3392 26.1999 20.3219 26.2242 20.3219 26.7525C20.3219 26.9263 20.3358 27.1209 20.3497 27.1904L20.3809 27.312L19.307 28.3512C17.2809 30.3113 16.5059 31.1211 16.1618 31.6354C15.9915 31.8891 15.988 31.903 16.0089 32.0803C16.0402 32.3479 16.1409 32.5217 16.4433 32.8206C16.6623 33.0395 16.7422 33.0986 16.8986 33.1438C17.1245 33.2098 17.2427 33.2098 17.472 33.1403ZM17.0063 32.6294C16.8777 32.5599 16.6275 32.2819 16.5649 32.1359C16.5371 32.0699 16.5232 31.9795 16.5337 31.9378C16.5476 31.8926 17.691 30.7179 19.0811 29.3312L21.6078 26.8046L21.7572 26.8046C21.8927 26.8046 21.931 26.8255 22.1187 27.0062C22.3724 27.2425 22.4349 27.3711 22.3897 27.5379C22.3619 27.6283 21.7711 28.2434 19.9118 30.0993C18.5703 31.4443 17.4234 32.5773 17.3678 32.612C17.2427 32.692 17.1384 32.6954 17.0063 32.6294ZM21.7676 30.1549C21.5348 30.0924 21.1907 29.936 21.0691 29.8352L20.9822 29.7622L21.4514 29.293L21.9206 28.8204L22.0943 28.876C22.3515 28.9559 22.7373 28.9281 22.9979 28.8065C23.1786 28.7265 23.3524 28.5667 24.2352 27.6874C24.7982 27.1244 25.2743 26.6656 25.2882 26.6656C25.3299 26.6656 26.032 27.3294 26.0563 27.3885C26.0806 27.458 23.8876 29.6649 23.6096 29.8526C23.0848 30.2036 22.3932 30.3148 21.7676 30.1549Z" fill="' + (colorCode || color) + '"/>' +
        '<path d="M21.5838 19.0692C21.5352 19.1144 21.4969 19.1735 21.4969 19.1978C21.4969 19.2604 21.6985 20.0215 21.7437 20.1327C21.8341 20.3621 22.2268 20.3099 22.2268 20.0667C22.2268 19.8929 22.0113 19.1387 21.9383 19.0588C21.8445 18.9545 21.6916 18.958 21.5838 19.0692Z" fill="' + (colorCode || color) + '"/>' +
        '<path d="M19.721 20.1257C19.6654 20.1709 19.6411 20.2265 19.6411 20.3169C19.6411 20.4316 19.6759 20.4802 20.0026 20.8069C20.3084 21.1127 20.3849 21.1718 20.4752 21.1718C20.6073 21.1718 20.7324 21.0467 20.7324 20.9112C20.7324 20.8277 20.6594 20.7374 20.357 20.435C19.9539 20.0319 19.8809 19.9971 19.721 20.1257Z" fill="' + (colorCode || color) + '"/>' +
        '<path d="M18.4733 21.9087C18.3865 22.0025 18.383 22.1485 18.4664 22.2423C18.4977 22.2806 18.7236 22.3848 18.9668 22.4752C19.3665 22.6246 19.4221 22.6351 19.5125 22.5968C19.6515 22.5412 19.7071 22.3848 19.6376 22.2528C19.5994 22.1728 19.509 22.1242 19.1684 21.9956C18.6958 21.8114 18.5776 21.7975 18.4733 21.9087Z" fill="' + (colorCode || color) + '"/></svg>';
    } else if (name === 'sleep') {
      svg = '<svg width="25" height="24" viewBox="0 0 25 24" fill="none" xmlns="http://www.w3.org/2000/svg">\n' +
        '<path fill-rule="evenodd" clip-rule="evenodd" d="M14.2199 1.35765L23.5047 10.6424C24.2545 11.3922 24.2545 12.6078 23.5047 13.3576L14.2199 22.6424C13.4701 23.3922 12.2545 23.3922 11.5047 22.6424L2.21995 13.3576C1.47014 12.6078 1.47014 11.3922 2.21995 10.6424L11.5047 1.35765C12.2545 0.607838 13.4701 0.607838 14.2199 1.35765Z" stroke="' + (colorCode || color) + '" stroke-width="0.5"/>\n' +
        '<path d="M15.3222 14.875C15.4556 15.15 15.5255 15.4481 15.5289 15.75H10.1956C10.1995 15.4474 10.2722 15.1491 10.409 14.875C10.5473 14.5936 10.7526 14.3456 11.0089 14.15L12.2223 13.2C12.4091 13.0532 12.5593 12.8697 12.6623 12.6625C12.7689 12.4563 12.8229 12.2294 12.8223 12H12.9023C12.9116 12.2313 12.9776 12.4588 13.0956 12.6625C13.1962 12.8675 13.3442 13.0488 13.5289 13.1938L14.7156 14.15C14.9722 14.3469 15.1796 14.5938 15.3222 14.875ZM9.65897 16.9025C9.8123 16.9675 9.97385 17 10.1436 17H15.5809C15.7542 16.9967 15.9175 16.9642 16.0709 16.9025C16.2233 16.84 16.3586 16.7521 16.4769 16.6388C16.5951 16.525 16.6889 16.3965 16.7582 16.2531C16.8275 16.1094 16.8622 15.9579 16.8622 15.7988C16.8622 15.5417 16.8326 15.2927 16.7735 15.0519C16.7148 14.8121 16.6311 14.5782 16.5235 14.3538C16.4168 14.1297 16.2823 13.9183 16.1229 13.7238C15.9606 13.526 15.7755 13.3458 15.5709 13.1863L14.3576 12.2394C14.32 12.2103 14.2897 12.1737 14.2689 12.1323C14.2482 12.0909 14.2374 12.0458 14.2374 12C14.2374 11.9543 14.2482 11.9091 14.2689 11.8677C14.2897 11.8264 14.32 11.7898 14.3576 11.7606L15.5709 10.8088C15.9815 10.4927 16.3108 10.0938 16.5342 9.64191C16.7543 9.18988 16.8663 8.69818 16.8622 8.20129C16.8611 8.04424 16.8264 7.88899 16.7603 7.74471C16.6941 7.60043 16.5977 7.47006 16.4769 7.36129C16.3568 7.25202 16.2177 7.16282 16.0655 7.09754C15.9136 7.03191 15.7481 6.99862 15.5809 7.00004H10.1436C9.9703 7.00296 9.80719 7.03546 9.6543 7.09754C9.50097 7.16004 9.36542 7.24796 9.24764 7.36129C9.13109 7.47385 9.03594 7.60427 8.96631 7.74692C8.89698 7.89067 8.86231 8.04212 8.86231 8.20129C8.86587 8.71545 8.97698 9.19566 9.19564 9.64191C9.41871 10.0928 9.7462 10.4915 10.1543 10.8088L11.3676 11.7606C11.4051 11.7899 11.4353 11.8264 11.456 11.8678C11.4767 11.9092 11.4874 11.9543 11.4874 12C11.4874 12.0457 11.4767 12.0909 11.456 12.1322C11.4353 12.1736 11.4051 12.2102 11.3676 12.2394L10.1543 13.1863C9.95022 13.3484 9.76498 13.5302 9.60163 13.7288C9.28104 14.1206 9.05701 14.5742 8.94564 15.0569C8.88975 15.3007 8.86182 15.5494 8.86231 15.7988C8.86587 15.9613 8.90053 16.1144 8.96631 16.2581C9.03298 16.401 9.12675 16.5279 9.24764 16.6388C9.36897 16.7496 9.50608 16.8375 9.65897 16.9025ZM15.7995 16.3313C15.7216 16.3601 15.6386 16.375 15.5549 16.375H10.1696C10.0837 16.374 9.99883 16.3575 9.91963 16.3263C9.8441 16.2961 9.77516 16.253 9.7163 16.1994C9.65604 16.1456 9.60837 16.0807 9.5763 16.0088C9.5447 15.9344 9.52864 15.855 9.52897 15.775C9.53036 15.3734 9.62451 14.9768 9.80496 14.6125C9.9853 14.2481 10.2505 13.9263 10.581 13.6706L11.7943 12.7181C11.9089 12.6273 11.9976 12.52 12.0603 12.3963C12.1221 12.2717 12.1541 12.1359 12.1541 11.9985C12.1541 11.861 12.1221 11.7253 12.0603 11.6006C11.9999 11.475 11.9088 11.3645 11.7943 11.2782L10.581 10.3307C10.4134 10.2034 10.263 10.0575 10.133 9.89628C10.0067 9.73705 9.89684 9.56691 9.80496 9.38816C9.71168 9.2079 9.64185 9.01779 9.59697 8.82191C9.5517 8.626 9.52891 8.42612 9.52897 8.22566C9.53252 8.13816 9.54986 8.06004 9.58097 7.99129C9.61208 7.92296 9.65719 7.85942 9.7163 7.80067C9.77364 7.74418 9.84288 7.69948 9.91963 7.66942C9.99894 7.63979 10.0836 7.62473 10.169 7.62504H15.5542C15.6475 7.63129 15.7309 7.64754 15.8042 7.67379C15.8775 7.70004 15.9453 7.74233 16.0075 7.80067C16.0673 7.85627 16.1147 7.9225 16.1469 7.99547C16.179 8.06845 16.1954 8.1467 16.1949 8.22566C16.1952 8.62889 16.101 9.02725 15.9189 9.39253C15.738 9.75533 15.4728 10.0756 15.1429 10.33L13.9296 11.2775C13.8149 11.365 13.7262 11.4723 13.6636 11.5994C13.6017 11.7241 13.5696 11.86 13.5696 11.9975C13.5696 12.1351 13.6017 12.2709 13.6636 12.3956C13.7262 12.5194 13.8149 12.6267 13.9296 12.7175L15.1429 13.67C15.4829 13.9367 15.7433 14.2508 15.9242 14.6125C16.1047 14.9738 16.1949 15.3613 16.1949 15.775C16.1899 15.8549 16.1724 15.9337 16.1429 16.0088C16.1122 16.0803 16.0661 16.1452 16.0075 16.1994C15.9475 16.2551 15.8767 16.2997 15.7989 16.3306" fill="' + (colorCode || color) + '"/>\n' +
        '</svg>'
    } else if (name === 'prompt') {
      svg = '<svg width="24px" height="24px" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g transform="translate(0.000000, 0.000000)" stroke="' + (colorCode || color) + '" stroke-width="0.5"><path d="M5.43471863,3.51471863 L18.5652814,3.51471863 C19.6256681,3.51471863 20.4852814,4.37433191 20.4852814,5.43471863 L20.4852814,18.5652814 C20.4852814,19.6256681 19.6256681,20.4852814 18.5652814,20.4852814 L5.43471863,20.4852814 C4.37433191,20.4852814 3.51471863,19.6256681 3.51471863,18.5652814 L3.51471863,5.43471863 C3.51471863,4.37433191 4.37433191,3.51471863 5.43471863,3.51471863 Z" id="Rectangle" transform="translate(12.000000, 12.000000) rotate(45.000000) translate(-12.000000, -12.000000) "></path></g><path d="M12.2944336,14.0712891 C12.2944336,13.5380859 12.3547363,13.1350098 12.4753418,12.8620605 C12.5959473,12.5891113 12.859375,12.2558594 13.265625,11.8623047 C13.8242188,11.320638 14.1955566,10.9101562 14.3796387,10.6308594 C14.5637207,10.3515625 14.6557617,9.98763021 14.6557617,9.5390625 C14.6557617,8.7985026 14.4050293,8.19018555 13.9035645,7.71411133 C13.4020996,7.23803711 12.7345378,7 11.9008789,7 C10.9995117,7 10.2906901,7.27823893 9.77441406,7.8347168 C9.25813802,8.39119466 9,9.12646484 9,10.0405273 L9,10.0405273 L10.1298828,10.0405273 C10.1510417,9.49039714 10.237793,9.06933594 10.3901367,8.77734375 C10.6609701,8.25260417 11.1497396,7.99023438 11.8564453,7.99023438 C12.4277344,7.99023438 12.8371582,8.14257812 13.0847168,8.44726562 C13.3322754,8.75195312 13.4560547,9.11165365 13.4560547,9.52636719 C13.4560547,9.82259115 13.3714193,10.1082357 13.2021484,10.3833008 C13.1090495,10.5398763 12.9863281,10.6901042 12.8339844,10.8339844 L12.8339844,10.8339844 L12.3261719,11.3354492 C11.8395182,11.8136393 11.5242513,12.2378743 11.3803711,12.6081543 C11.2364909,12.9784342 11.1645508,13.4661458 11.1645508,14.0712891 L11.1645508,14.0712891 L12.2944336,14.0712891 Z M12.4023438,16.4453125 L12.4023438,15.125 L11.1391602,15.125 L11.1391602,16.4453125 L12.4023438,16.4453125 Z" id="?" fill="' + (colorCode || color) + '" fill-rule="nonzero"></path></g></svg>';
    }
    const symbol: any = {};
    symbol[mxConstants.STYLE_SHAPE] = mxConstants.SHAPE_IMAGE;
    symbol.image = WorkflowService.svgToImageURL(svg);
    symbol.perimeter = 'rectanglePerimeter';
    symbol.labelBackgroundColor = 'transparent';
    symbol.fontSize = '12';
    symbol.align = 'center';
    if (name.match('try') || name == 'job' || name.match('if') || name.match('when') || name.match('caseWhen') || name.match('cycle') || name.match('elseWhen')) {
      symbol.verticalAlign = 'top';
      symbol.verticalLabelPosition = 'bottom';
    } else {
      // No name on these symbols (it is shown in the tooltip). noLabel instead
      // of a huge, transparent 70px label: mxGraph counts every label's box
      // in the diagram's size, so hidden labels stretched the scroll area, the
      // minimap's picture and the centring by up to ~300px beside a symbol.
      symbol.noLabel = 1;
    }
    if (graph) {
      graph.getStylesheet().putCellStyle(name, symbol);
    } else {
      return 'symbol;image=data:image/svg+xml,' + window.btoa(svg);
    }
  }

  static setStyleToVertex(name: string, colorCode: string, theme: string, graph: any = null): any {
    const vertexStyle: any = {};
    vertexStyle[mxConstants.STYLE_ROUNDED] = true;
    if (name === 'if' || name === 'when' || name === 'caseWhen' || name === 'cycle' || name === 'elseWhen' || name.match('try')) {
      vertexStyle.shape = 'rhombus';
      vertexStyle.perimeter = 'rhombusPerimeter';
    }

    if (name === 'job') {
      vertexStyle.image = theme === 'dark' ? './assets/mxgraph/images/symbols/job-white.svg' : './assets/mxgraph/images/symbols/job.svg';
      vertexStyle.shape = 'label';
      vertexStyle.strokeColor = colorCode || '#90C7F5';
      vertexStyle.fillColor = colorCode || '#90C7F5';
      vertexStyle.gradientColor = '#fff';
      vertexStyle.imageWidth = '20';
      vertexStyle.imageHeight = '20';
    } else if (name === 'if') {
      vertexStyle.strokeColor = colorCode || '#CDEB8B';
      vertexStyle.fillColor = colorCode || '#CDEB8B';
    } else if (name === 'when') {
      vertexStyle.strokeColor = colorCode || '#dab2ff';
      vertexStyle.fillColor = colorCode || '#dab2ff';
    } else if (name === 'cycle') {
      vertexStyle.strokeColor = colorCode || '#C2b280';
      vertexStyle.fillColor = colorCode || '#C2b280';
    } else if (name === 'elseWhen') {
      vertexStyle.strokeColor = colorCode || '#dab2ff';
      vertexStyle.fillColor = colorCode || '#dab2ff';
    } else if (name === 'retry') {
      vertexStyle.strokeColor = colorCode || '#FFC7C7';
      vertexStyle.fillColor = colorCode || '#FFC7C7';
    } else if (name === 'try') {
      vertexStyle.strokeColor = colorCode || '#FFCF8A';
      vertexStyle.fillColor = colorCode || '#FFCF8A';
    } else if (name === 'catch') {
      vertexStyle.shape = 'rectangle';
      vertexStyle.perimeter = 'rectanglePerimeter';
      vertexStyle.strokeColor = colorCode || '#FFCF8c';
      vertexStyle.fillColor = colorCode || '#FFCF8c';
    } else if (name === 'caseWhen') {
      vertexStyle.strokeColor = colorCode || '#dab2ff';
      vertexStyle.fillColor = colorCode || '#dab2ff';
    } else if (name === 'dashRectangle') {
      vertexStyle.shape = 'rectangle';
      vertexStyle.perimeter = 'rectanglePerimeter';
      vertexStyle.strokeColor = colorCode || '#FFCF8c';
      vertexStyle.fillColor = colorCode || '#FFCF8c';
      vertexStyle.dashed = '1';
      vertexStyle.shadow = '0';
      vertexStyle.opacity = '70';
    } else {
      vertexStyle[mxConstants.STYLE_ROUNDED] = false;
      vertexStyle.shape = 'rectangle';
      vertexStyle.perimeter = 'rectanglePerimeter';
      vertexStyle.strokeColor = colorCode;
      vertexStyle.fillColor = colorCode;
    }

    if (theme === 'dark') {
      vertexStyle.gradientColor = '#333';
    } else {
      vertexStyle.gradientColor = '#fff';
    }

    if (graph) {
      graph.getStylesheet().putCellStyle(name, vertexStyle);
    } else {
      if (name === 'job') {
        return 'shape=label;whiteSpace=wrap;html=1;rounded=1;fillColor=' + vertexStyle.fillColor + ';strokeColor='
          + vertexStyle.strokeColor + ';gradientColor=' + vertexStyle.gradientColor + ';image=' + vertexStyle.image + ';imageWidth=20;imageHeight=20;';
      } else {
        return 'shape=' + vertexStyle.shape + ';whiteSpace=wrap;html=1;rounded=1;fillColor=' + vertexStyle.fillColor
          + ';strokeColor=' + vertexStyle.strokeColor + ';gradientColor=' + vertexStyle.gradientColor + ';';
      }
    }
  }


  getStyleOfSymbol(name: string, image: string): any {
    let svg;
    let color = '#333333';
    if (this.theme === 'dark') {
      color = '#ffffff';
    }
    if (name === 'Fork') {
      let path = '<path d="M32.54,30.5 L32,30.5 C29.63,30.5 28.46,29.36 26.99,27.92 C26.33,27.29 25.64,26.6 24.83,26.03 C25.73,25.43 26.45,24.71 27.11,24.05 C28.55,22.64 29.69,21.5 32,21.5 L32.54,21.5 L32.54,23.15 L38,20 L32.54,16.85 L32.54,18.5 L32,18.5 C28.46,18.5 26.63,20.3 25.01,21.92 C23.54,23.36 22.37,24.5 20,24.5 L19.61,24.5 L14.15,24.5 L14.15,27.5 L19.61,27.5 L20,27.5 C22.31,27.5 23.45,28.64 24.89,30.05 C26.45,31.58 28.4,33.5 32,33.5 L32.54,33.5 L32.54,35.15 L38,32 L32.54,28.85 L32.54,30.5 Z" id="Shape" fill="#fafafa" fill-rule="nonzero"></path>';
      if (this.theme !== 'dark') {
        path = '<path d="M32.54,30.5 L32,30.5 C29.63,30.5 28.46,29.36 26.99,27.92 C26.33,27.29 25.64,26.6 24.83,26.03 C25.73,25.43 26.45,24.71 27.11,24.05 C28.55,22.64 29.69,21.5 32,21.5 L32.54,21.5 L32.54,23.15 L38,20 L32.54,16.85 L32.54,18.5 L32,18.5 C28.46,18.5 26.63,20.3 25.01,21.92 C23.54,23.36 22.37,24.5 20,24.5 L19.61,24.5 L14.15,24.5 L14.15,27.5 L19.61,27.5 L20,27.5 C22.31,27.5 23.45,28.64 24.89,30.05 C26.45,31.58 28.4,33.5 32,33.5 L32.54,33.5 L32.54,35.15 L38,32 L32.54,28.85 L32.54,30.5 Z" id="Shape" fill="#50514f" fill-rule="nonzero"></path>';
      }
      const fillColor = '#FFEE73';
      svg = '<svg width="48px" height="48px" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="grad2" y1="100%" x2="100%" y2="0%"><stop offset="0%" style="stop-color:transparent;stop-opacity:1" /><stop offset="100%" style="stop-color:transparent;stop-opacity:1" /></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g id="noun_fork_60030" transform="translate(24.000000, 24.000000) rotate(90.000000) translate(-24.000000, -24.000000) translate(-2.000000, -2.000000)"><rect id="Rectangle-33" stroke="' + fillColor + '" fill="url(#grad2)" transform="translate(25.955844, 26.044156) rotate(45.000000) translate(-25.955844, -26.044156) " x="8.45584412" y="8.54415588" width="35" height="35" rx="4"></rect>' + path + '</g></g></svg>';
    } else if (name === 'ForkList') {
      const fillColor = '#97B0FF';
      svg = '<svg width="52px" height="52px" viewBox="0 0 52 52" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="transparent" offset="0%"></stop><stop stop-color="transparent" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g id="fork" transform="translate(1.000000, 1.000000)" fill-rule="nonzero"><g id="noun_fork_60030" transform="translate(24.748737, 24.748737) rotate(90.000000) translate(-24.748737, -24.748737) "><rect id="Rectangle-33" stroke="' + fillColor + '" fill="url(#linearGradient-1)" transform="translate(24.748737, 24.748737) rotate(45.000000) translate(-24.748737, -24.748737) " x="7.24873734" y="7.24873734" width="35" height="35" rx="4"></rect><g id="noun_fork_60030-copy-2" transform="translate(13.000000, 12.497475)" fill="' + color + '"><path d="M18.54,2.85 L24,6 L18.54,9.15 L18.54,7.5 L18,7.5 C15.69,7.5 14.55,8.64 13.11,10.05 C12.45,10.71 11.73,11.43 10.83,12.03 C11.64,12.6 12.33,13.29 12.99,13.92 C14.39875,15.3 15.5319792,16.4044792 17.7098915,16.4941233 L18,16.5 L18.54,16.5 L18.54,14.85 L24,18 L18.54,21.15 L18.54,19.5 L18,19.5 C14.4,19.5 12.45,17.58 10.89,16.05 C10.0856923,15.2624487 9.37497704,14.5591306 8.50170293,14.0916454 L8.50081732,9.93957451 C9.4262588,9.4694162 10.1690375,8.7438 11.01,7.92 C12.576,6.354 14.3382333,4.6198 17.6516444,4.50592667 L18,4.5 L18.54,4.5 L18.54,2.85 Z M6.75,4 C7.16421356,4 7.5,4.33578644 7.5,4.75 L7.5,19.25 C7.5,19.6642136 7.16421356,20 6.75,20 C6.33578644,20 6,19.6642136 6,19.25 L6,4.75 C6,4.33578644 6.33578644,4 6.75,4 Z M3.75,4 C4.16421356,4 4.5,4.33578644 4.5,4.75 L4.5,19.25 C4.5,19.6642136 4.16421356,20 3.75,20 C3.33578644,20 3,19.6642136 3,19.25 L3,4.75 C3,4.33578644 3.33578644,4 3.75,4 Z M0.75,4 C1.16421356,4 1.5,4.33578644 1.5,4.75 L1.5,19.25 C1.5,19.6642136 1.16421356,20 0.75,20 C0.335786438,20 -3.47438424e-16,19.6642136 -3.98164955e-16,19.25 L4.89703974e-16,4.75 C4.38977443e-16,4.33578644 0.335786438,4 0.75,4 Z" id="Combined-Shape"></path></g></g></g></g></svg>';
    } else if (name === 'Lock') {
      const fillColor = '#d4baff';
      svg = '<svg width="50px" height="50px" viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="transparent" offset="0%"></stop><stop stop-color="transparent" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g fill-rule="nonzero"><g transform="translate(25.000000, 25.000000) rotate(90.000000) translate(-25.000000, -25.000000) "><rect stroke="' + fillColor + '" fill="url(#linearGradient-1)" transform="translate(24.955844, 25.044156) rotate(45.000000) translate(-24.955844, -25.044156) " x="7.45584417" y="7.544156" width="35" height="35" rx="4"></rect><g transform="translate(25.000000, 25.000000) rotate(-90.000000) translate(-25.000000, -25.000000) translate(13.000000, 13.000000)" fill="' + color + '"><path d="M12,1.5 C14.7273287,1.5 17.0094053,3.13098933 17.5864163,5.31512764 C17.08783,5.60061864 16.4844995,5.65550598 15.9379167,5.45512365 C15.4565605,3.98001796 13.8757001,2.9 12,2.9 C9.74065332,2.9 7.90909095,4.46700338 7.90909095,6.4 L7.90909095,6.4 L7.90909095,8.5 L14.9999999,8.499 L15,8.5 L17.7269999,8.561 C19.5642353,8.89080629 20.9019887,10.235545 20.9948437,11.8226924 L21,12 L21,19 C21,20.9329966 19.1684375,22.5 16.9090909,22.5 L16.9090909,22.5 L7.09090914,22.5 C4.83156246,22.5 3,20.9329966 3,19 L3,19 L3,12 C2.99960326,10.3365598 4.36772903,8.90268801 6.27272733,8.57 L6.27272733,8.57 L6.27272733,6.4 C6.27272733,3.69380473 8.83691464,1.5 12,1.5 Z M16.9090909,9.9 L7.09090914,9.9 C5.73530113,9.9 4.63636371,10.840202 4.63636371,12 L4.63636371,12 L4.63636371,19 C4.63636371,20.159798 5.73530113,21.1 7.09090914,21.1 L7.09090914,21.1 L16.9090909,21.1 C18.2646989,21.1 19.3636363,20.159798 19.3636363,19 L19.3636363,19 L19.3636363,12 C19.3636363,10.840202 18.2646989,9.9 16.9090909,9.9 L16.9090909,9.9 Z M12.1789153,12.7026676 C13.0109567,12.7809635 13.6397863,13.3838555 13.6363775,14.1 C13.6334866,14.7011593 13.1823449,15.2336383 12.5154545,15.423 L13.1209091,16.97 C13.2780182,17.3852102 13.1049688,17.8397604 12.6921755,18.096158 C12.2793823,18.3525555 11.7206177,18.3525555 11.3078245,18.096158 C10.8950312,17.8397604 10.7219818,17.3852102 10.8790909,16.97 L11.4845455,15.423 C10.690102,15.1974066 10.2227376,14.4952412 10.4013274,13.7955801 C10.5799172,13.095919 11.3468739,12.6243718 12.1789153,12.7026676 Z" id="Combined-Shape"></path></g></g></g></g></svg>';
    } else if (name === 'AddOrder') {
      const fillColor = '#ffb481';
      svg = '<svg width="52px" height="52px" viewBox="0 0 52 52" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x1="0%" y1="100%" x2="100%" y2="0%" id="linearGradient-1"><stop stop-color="transparent" offset="0%"></stop><stop stop-color="transparent" offset="100%"></stop></linearGradient></defs><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd"><g transform="translate(1.000000, 1.000000)"><g id="noun_fork_60030" transform="translate(24.748737, 24.748737) rotate(90.000000) translate(-24.748737, -24.748737) " fill="url(#linearGradient-1)" fill-rule="nonzero" stroke="' + fillColor + '"><rect id="Rectangle-33" transform="translate(24.748737, 24.748737) rotate(45.000000) translate(-24.748737, -24.748737) " x="7.24873734" y="7.24873734" width="35" height="35" rx="4"></rect></g><g id="noun_Add-Receipt_783557" transform="translate(13.000000, 14.000000)" fill="' + color + '"><path d="M15.9560181,14.9122362 L12.4359743,14.9122362 L12.4359743,13.6516532 L15.9560181,13.6516532 L15.9560181,10.0879853 L17.2011698,10.0879853 L17.2011698,13.6516532 L20.7212136,13.6516532 L20.7212136,14.9122362 L17.2011698,14.9122362 L17.2011698,18.4759041 L15.9560181,18.4759041 L15.9560181,14.9122362 Z M4.5,9.26058293 L15.5,9.26058293 L15.5,8 L4.5,8 L4.5,9.26058293 Z M4.5,6.26058293 L17.2,6.26058293 L17.2,5 L4.5,5 L4.5,6.26058293 Z M4.5,12.2605829 L13.7085193,12.2605829 L13.7085193,11 L4.5,11 L4.5,12.2605829 Z M4.5,14.9105829 L10.9959564,14.9105829 L10.9959564,13.65 L4.5,13.65 L4.5,14.9105829 Z" id="Shape"></path></g></g></g></svg>';
    } else if (name === 'ConsumeNotices') {
      const fillColor = '#00E0F5';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M28.0797 46.9203L47.1716 27.8284C48.7337 26.2663 48.7337 23.7337 47.1716 22.1716L28.0797 3.07969C26.5176 1.51759 23.9849 1.51759 22.4228 3.07969L3.33095 22.1716C1.76885 23.7337 1.76885 26.2663 3.33095 27.8284L22.4228 46.9203C23.9849 48.4824 26.5176 48.4824 28.0797 46.9203Z" fill="url(#paint0_linear_8_184)" stroke="' + fillColor + '"/><path d="M26.7583 31.0654C26.7207 31.0267 26.6689 31.0048 26.6149 31.0048C26.5609 31.0048 26.5092 31.0267 26.4715 31.0654L26.1063 31.4411C26.0308 31.5187 26.0308 31.6423 26.1063 31.7199L27.4849 33.1372H18.1966C16.2828 33.1372 14.7156 31.5336 14.7156 29.5512C14.7156 27.6384 16.1748 26.0781 17.9966 25.971V31.0303C17.9966 31.0847 18.0187 31.1367 18.0579 31.1744C18.097 31.2121 18.1498 31.2322 18.2042 31.2302L19.0075 31.1999C19.115 31.1958 19.2 31.1075 19.2 31V25.036C19.2 24.9263 19.1117 24.8371 19.0021 24.836C17.2089 24.8175 15.9021 25.3656 15.0441 26.2482C14.1882 27.1287 13.8 28.3204 13.8 29.5512C13.8 32.0362 15.767 34.0676 18.1966 34.0676H27.4849L26.1063 35.4849C26.0308 35.5625 26.0308 35.6861 26.1063 35.7638L26.4715 36.1394C26.5092 36.1782 26.5609 36.2 26.6149 36.2C26.6689 36.2 26.7207 36.1781 26.7583 36.1394L29.0887 33.7418C29.1641 33.6642 29.1641 33.5406 29.0887 33.463L26.7583 31.0654ZM31.8034 16.9324H22.5149L23.893 15.5143C23.9685 15.4367 23.9685 15.3131 23.893 15.2355L23.5285 14.8606C23.4908 14.8218 23.4391 14.8 23.3851 14.8C23.3311 14.8 23.2793 14.8219 23.2417 14.8606L20.9113 17.2582C20.8359 17.3358 20.8359 17.4594 20.9114 17.537L23.2424 19.9339C23.2801 19.9726 23.3318 19.9944 23.3858 19.9944C23.4398 19.9944 23.4916 19.9726 23.5292 19.9338L23.8937 19.5589C23.9692 19.4813 23.9692 19.3577 23.8937 19.2801L22.5151 17.8628H31.8034C33.7172 17.8628 35.2844 19.4664 35.2844 21.4488C35.2844 23.3616 33.8252 24.9219 32.0034 25.029V19.6556C32.0034 19.5452 31.9138 19.4556 31.8034 19.4556H31C30.8895 19.4556 30.8 19.5452 30.8 19.6556V25.7652C30.8 25.8756 30.8895 25.9652 31 25.9652C32.7291 25.9652 34.0327 25.4697 34.9056 24.6451C35.7789 23.8201 36.2 22.6852 36.2 21.4488C36.2 18.963 34.233 16.9324 31.8034 16.9324Z" fill="' + (color) + '" stroke="' + (color) + '" stroke-width="0.4" stroke-linejoin="round"/><path d="M21.8 28.4463C21.8 28.5568 21.8895 28.6463 22 28.6463H22.5156C22.6261 28.6463 22.7156 28.5568 22.7156 28.4463V28.0773C22.7156 26.9816 23.4377 26.0065 24.4655 25.7044L24.4661 25.7042C24.6399 25.6526 24.7638 25.5036 24.7908 25.3279L24.7908 25.3279L24.791 25.3265C24.8169 25.1501 24.7412 24.9712 24.5921 24.8703L24.5919 24.8702C24.315 24.6834 24.1486 24.3689 24.1486 24.0268C24.1486 23.4661 24.5914 23.0188 25.1231 23.0188C25.6548 23.0188 26.0976 23.4661 26.0976 24.0268C26.0976 24.3681 25.9313 24.6827 25.6541 24.8703L25.6538 24.8706C25.5043 24.9722 25.4293 25.1502 25.4552 25.3265C25.4813 25.5043 25.6073 25.6529 25.7801 25.7042L25.7807 25.7044C26.8078 26.0065 27.5299 26.9816 27.5299 28.0773V28.4463C27.5299 28.5568 27.6194 28.6463 27.7299 28.6463H28.2462C28.3567 28.6463 28.4462 28.5568 28.4462 28.4463V28.0773C28.4462 26.8214 27.7576 25.6779 26.7028 25.0907C26.9033 24.7792 27.0139 24.4108 27.0139 24.0268C27.0139 22.9634 26.1713 22.0885 25.1238 22.0885C24.0763 22.0885 23.2344 22.9635 23.2344 24.0268C23.2344 24.4108 23.345 24.779 23.545 25.0905C22.4888 25.6776 21.8 26.8212 21.8 28.0773V28.4463Z" fill="' + color + '" stroke="' + color + '" stroke-width="0.4" stroke-linejoin="round"/><defs><linearGradient id="paint0_linear_8_184" x1="25.2513" y1="0.251263" x2="25.2513" y2="49.7487" gradientUnits="userSpaceOnUse"><stop stop-color="' + fillColor + '"/><stop offset="1" stop-color="' + fillColor + '"/></linearGradient></defs></svg>';
    } else if (name === 'StickySubagent') {
      const fillColor = '#59D0C9';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M28.0797 46.9203L47.1716 27.8284C48.7337 26.2663 48.7337 23.7337 47.1716 22.1716L28.0797 3.07969C26.5176 1.51759 23.9849 1.51759 22.4228 3.07969L3.33095 22.1716C1.76885 23.7337 1.76885 26.2663 3.33095 27.8284L22.4228 46.9203C23.9849 48.4824 26.5176 48.4824 28.0797 46.9203Z" fill="url(#paint0_linear_19_258)" stroke="' + fillColor + '"/><path d="M17.4921 35C17.3879 34.9343 17.3041 34.8409 17.2502 34.7301C17.1964 34.6194 17.1745 34.4957 17.1872 34.3732C17.1872 33.1875 17.1872 32.0017 17.1872 30.799C17.1872 30.6127 17.1872 30.528 16.95 30.4771C16.1369 30.2908 15.2561 30.0537 14.5277 29.8504C14.155 29.7487 14.0534 29.5455 14.155 29.1728L17.9156 15.113C18.0341 14.6726 18.2035 14.5879 18.644 14.6895L24.2848 16.2141H24.3865C24.3956 16.1694 24.3956 16.1233 24.3865 16.0786C24.4939 15.6825 24.7092 15.3239 25.0082 15.0428C25.3073 14.7617 25.6784 14.569 26.0804 14.4862C26.1652 14.454 26.2367 14.3944 26.2837 14.3168C26.4297 13.8688 26.7281 13.486 27.127 13.2351C27.5259 12.9841 28.0002 12.8809 28.4673 12.9433C28.9344 13.0057 29.3649 13.2299 29.6839 13.5767C30.003 13.9236 30.1904 14.3713 30.2137 14.842C30.277 15.2871 30.1897 15.7406 29.9656 16.1304C29.7415 16.5203 29.3936 16.824 28.9771 16.9933C28.7399 16.9933 28.8077 17.2643 28.723 17.4337L29.1295 17.5523L31.7721 18.2299C32.2125 18.3485 32.3142 18.5178 32.1956 18.9413C32.0296 19.4904 31.9496 20.0618 31.9584 20.6353C31.9584 25.209 31.9584 29.7826 31.9584 34.3563C31.9719 34.4765 31.9502 34.5981 31.8961 34.7063C31.842 34.8145 31.7578 34.9047 31.6535 34.9661L17.4921 35ZM18.6948 15.6042L15.0697 29.1559L24.9793 31.7815C24.974 31.7365 24.974 31.691 24.9793 31.646C25.1657 30.9515 25.352 30.2739 25.5214 29.5963C25.623 29.2575 25.8094 29.1389 26.1482 29.2406L27.3848 29.5624L28.3503 29.8165L31.3655 18.9922H31.2808L28.4011 18.2299C28.2656 18.2299 28.2148 18.2299 28.1301 18.3315C27.8387 18.6228 27.467 18.8204 27.0625 18.8989C26.658 18.9774 26.2394 18.9332 25.8602 18.7719C25.7863 18.7223 25.703 18.6881 25.6155 18.6714C25.528 18.6547 25.438 18.6559 25.351 18.6749C25.264 18.6939 25.1817 18.7303 25.1091 18.7819C25.0365 18.8335 24.9751 18.8993 24.9285 18.9752C24.8919 19.0181 24.8465 19.0525 24.7953 19.0762C24.7441 19.0998 24.6884 19.112 24.6321 19.112C24.5757 19.112 24.52 19.0998 24.4688 19.0762C24.4177 19.0525 24.3722 19.0181 24.3356 18.9752C24.2892 18.9355 24.2518 18.8861 24.2262 18.8305C24.2006 18.775 24.1874 18.7145 24.1874 18.6534C24.1874 18.5922 24.2006 18.5317 24.2262 18.4762C24.2518 18.4206 24.2892 18.3713 24.3356 18.3315L24.7422 17.9588C24.6406 17.7048 24.5559 17.4845 24.4542 17.2813C24.4156 17.1994 24.3498 17.1335 24.2679 17.0949L20.4057 16.0616L18.6948 15.6042ZM18.068 30.8498V34.2377H31.0945V23.1423C31.0594 23.2011 31.031 23.2636 31.0098 23.3287C30.4 25.6494 29.7732 27.9701 29.1465 30.2908C29.1265 30.3871 29.0859 30.4778 29.0274 30.5568C28.9689 30.6358 28.8939 30.7011 28.8077 30.7482C27.7405 31.358 26.6733 31.9678 25.623 32.5946C25.5347 32.6323 25.4396 32.6518 25.3435 32.6518C25.2475 32.6518 25.1524 32.6323 25.064 32.5946L19.9822 31.2055L18.068 30.8498ZM28.2317 16.2988C28.5153 16.2644 28.7765 16.1274 28.966 15.9137C29.1555 15.6999 29.2601 15.4241 29.2601 15.1384C29.2601 14.8527 29.1555 14.577 28.966 14.3632C28.7765 14.1494 28.5153 14.0124 28.2317 13.9781C28.0676 13.9582 27.9011 13.9734 27.7432 14.0226C27.5854 14.0718 27.4398 14.154 27.316 14.2637C27.1923 14.3733 27.0932 14.508 27.0254 14.6588C26.9575 14.8096 26.9224 14.9731 26.9224 15.1384C26.9224 15.3038 26.9575 15.4672 27.0254 15.618C27.0932 15.7688 27.1923 15.9035 27.316 16.0131C27.4398 16.1228 27.5854 16.205 27.7432 16.2542C27.9011 16.3035 28.0676 16.3186 28.2317 16.2988V16.2988ZM27.9776 17.0949C27.5563 17.0189 27.1683 16.8159 26.8655 16.5131C26.5627 16.2104 26.3597 15.8223 26.2837 15.401C26.0024 15.4864 25.7571 15.6621 25.5856 15.901C25.4141 16.1398 25.3261 16.4284 25.3351 16.7223C25.3643 17.0292 25.4961 17.3173 25.7091 17.5402C25.9222 17.7631 26.2041 17.9077 26.5094 17.9508C26.8147 17.9938 27.1256 17.9328 27.392 17.7775C27.6583 17.6223 27.8647 17.3818 27.9776 17.0949V17.0949ZM26.0465 31.3919L27.6558 30.4602L26.2837 30.0875L26.0465 31.3919Z" fill="' + (color) + '"/><path d="M28.4181 22.9899C28.4232 23.0589 28.4106 23.1281 28.3815 23.1909C28.3524 23.2537 28.3077 23.3081 28.2518 23.3488C28.1958 23.3895 28.1303 23.4153 28.0616 23.4236C27.9929 23.4319 27.9232 23.4226 27.8591 23.3964L25.3859 22.7358L19.5079 21.1604C19.2538 21.1604 19.1352 20.9571 19.1352 20.7369C19.1238 20.6479 19.145 20.5577 19.1948 20.483C19.2446 20.4083 19.3197 20.3541 19.4062 20.3304C19.4993 20.2967 19.6012 20.2967 19.6942 20.3304L27.9776 22.5495C28.2995 22.6341 28.4181 22.7697 28.4181 22.9899Z" fill="' + (color) + '"/><path d="M19.0674 21.9396L19.8805 22.1598L27.5203 24.1926H27.7235C27.8314 24.2263 27.9214 24.3014 27.9738 24.4015C28.0262 24.5015 28.0367 24.6183 28.003 24.7262C27.9694 24.834 27.8942 24.924 27.7941 24.9764C27.6941 25.0288 27.5773 25.0394 27.4694 25.0057L26.0127 24.6161L19.0844 22.7527C18.8811 22.7527 18.6948 22.6341 18.6948 22.4309C18.6897 22.2808 18.7311 22.1329 18.8134 22.0074C18.8134 22.0074 18.9827 21.9904 19.0674 21.9396Z" fill="' + (color) + '"/><path d="M21.439 24.633C21.4444 24.7037 21.4326 24.7747 21.4047 24.8399C21.3768 24.9051 21.3336 24.9625 21.2787 25.0074C21.2238 25.0524 21.1589 25.0833 21.0895 25.0978C21.0201 25.1122 20.9482 25.1097 20.88 25.0904C20.6089 25.0904 20.3549 24.9549 20.1008 24.8871L18.5931 24.4806C18.5281 24.4755 18.4649 24.456 18.4083 24.4235C18.3517 24.391 18.303 24.3464 18.2658 24.2928C18.2285 24.2392 18.2037 24.178 18.193 24.1136C18.1823 24.0492 18.1861 23.9832 18.204 23.9205C18.2219 23.8577 18.2536 23.7997 18.2967 23.7507C18.3398 23.7017 18.3932 23.6629 18.4531 23.637C18.5131 23.6112 18.578 23.599 18.6432 23.6013C18.7085 23.6037 18.7724 23.6205 18.8303 23.6505L20.6428 24.1418L21.1341 24.2773C21.2143 24.3 21.286 24.3459 21.3402 24.4091C21.3944 24.4724 21.4288 24.5503 21.439 24.633V24.633Z" fill="' + (color) + '"/><path d="M22.4554 25.192C22.455 25.0808 22.4967 24.9736 22.5722 24.892C22.6476 24.8103 22.7511 24.7601 22.8619 24.7516C22.9258 24.7389 22.9917 24.7405 23.0549 24.7563C23.118 24.7721 23.1769 24.8018 23.2273 24.8431C23.2776 24.8844 23.3182 24.9363 23.346 24.9952C23.3738 25.0541 23.3883 25.1184 23.3883 25.1835C23.3883 25.2487 23.3738 25.313 23.346 25.3718C23.3182 25.4307 23.2776 25.4827 23.2273 25.524C23.1769 25.5653 23.118 25.5949 23.0549 25.6108C22.9917 25.6266 22.9258 25.6282 22.8619 25.6155C22.7539 25.6072 22.6528 25.5595 22.5778 25.4814C22.5028 25.4032 22.4592 25.3002 22.4554 25.192V25.192Z" fill="' + (color) + '"/><defs><linearGradient id="paint0_linear_19_258" x1="25.2513" y1="0.251263" x2="25.2513" y2="49.7487" gradientUnits="userSpaceOnUse"><stop stop-color="' + fillColor + '"/><stop offset="1" stop-color="' + fillColor + '"/></linearGradient></defs></svg>';
    } else if (name === 'Options') {
      const fillColor = '#B0BEC5';
      svg = '<svg width="50" height="50" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M28.0797 46.669L47.1716 27.5771C48.7337 26.015 48.7337 23.4824 47.1716 21.9203L28.0797 2.82841C26.5176 1.26631 23.9849 1.26631 22.4228 2.82841L3.33095 21.9203C1.76885 23.4824 1.76885 26.015 3.33095 27.5771L22.4228 46.669C23.9849 48.2311 26.5176 48.2311 28.0797 46.669Z" fill="url(#paint0_linear_6_158)" stroke="' + fillColor + '"/><path d="M28.9394 15.0712C27.8946 15.3087 26.9576 16.0293 26.411 17.0151C26.1284 17.5219 25.8904 18.3771 25.8904 18.872V19.0739H26.4482H27.0059V18.9353C27.0059 18.6701 27.1249 18.1831 27.2625 17.8663C27.7272 16.8211 28.6531 16.1837 29.709 16.1837C30.1627 16.1837 30.5159 16.2708 30.9286 16.4806C31.4715 16.7578 31.9362 17.2527 32.1891 17.8188C32.4084 18.3137 32.4047 18.3216 32.0329 18.0128L31.6983 17.7317L31.3636 18.195C31.1777 18.4483 31.0364 18.6701 31.0439 18.6859C31.0513 18.6978 31.5012 19.0778 32.0441 19.5252L33.0257 20.3408L33.9664 19.5648C34.4832 19.1372 34.9331 18.7611 34.9703 18.7255C35.0261 18.6621 35.0075 18.6265 34.7026 18.2108C34.5204 17.9653 34.3642 17.7594 34.3568 17.7555C34.3493 17.7515 34.1634 17.8941 33.9441 18.0762C33.721 18.2583 33.5388 18.4008 33.5351 18.3929C33.5313 18.385 33.4904 18.2227 33.4458 18.0247C33.0963 16.54 31.8879 15.3483 30.4341 15.0514C30.0548 14.9761 29.3298 14.9841 28.9394 15.0712Z" fill="' + color + '"/><path d="M16.0037 25.8124C16.0037 31.8304 16.0074 32.3371 16.0669 32.5787C16.2305 33.2359 16.7325 33.7664 17.3646 33.9406C17.5505 33.9921 18.4726 34 24.4106 34C31.2335 34 31.2483 34 31.4789 33.9169C31.925 33.7585 32.3155 33.3982 32.5125 32.9667C32.5943 32.7925 35 23.4844 35 23.3498C35 23.3261 34.2861 23.3102 33.1037 23.3102H31.2074V22.0037V20.6972H27.3926H23.5777L22.7485 20.0043L21.9157 19.3115H18.9597H16L16.0037 25.8124ZM22.3432 21.1802L23.1575 21.8651L26.6155 21.8849L30.0734 21.9047L30.0845 22.6055L30.092 23.3102H25.5409C21.2352 23.3102 20.9861 23.3142 20.9675 23.3775C20.9564 23.4171 20.4544 25.3888 19.8483 27.7643C19.246 30.1398 18.7254 32.1471 18.692 32.2263C18.5432 32.5866 18.2309 32.7925 17.8368 32.7925C17.6137 32.7925 17.5505 32.7766 17.4241 32.6856C17.3348 32.6222 17.2419 32.5114 17.1935 32.4084L17.1155 32.2342V26.3667V20.4992H19.3241H21.529L22.3432 21.1802ZM33.5499 24.5138C33.5499 24.5217 33.1 26.2955 32.5497 28.4532C31.9325 30.8762 31.5198 32.4282 31.4677 32.5153C31.4231 32.5945 31.3227 32.6895 31.2409 32.7331C31.0996 32.8122 30.9955 32.8122 25.3885 32.8122H19.681L19.7368 32.6697C19.7665 32.5905 20.2462 30.7535 20.7965 28.5839C21.3505 26.4103 21.8115 24.6049 21.8227 24.5653C21.8413 24.502 22.1536 24.498 27.6975 24.498C30.9174 24.498 33.5499 24.5059 33.5499 24.5138Z" fill="' + color + '"/><path d="M22.9902 31.0306V31.6245H26.3552H29.7202V31.0306V30.4368H26.3552H22.9902V31.0306Z" fill="' + color + '"/><defs><linearGradient id="paint0_linear_6_158" x1="25.2513" y1="-1.86563e-05" x2="25.2513" y2="49.4975" gradientUnits="userSpaceOnUse"><stop stop-color="' + fillColor + '"/><stop offset="1" stop-color="' + fillColor + '"/></linearGradient></defs></svg>';
    } else if (name === 'AdmissionTime') {
      const fillColor = '#ffd96a';

      svg = `<svg width="50" height="50" viewBox="0 0 37.5 37.5" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="c"><path d="m1.3047 1.3047h34.695v34.695h-34.695z"/></clipPath>
    <clipPath id="f"><path d="m20.746 2.2422 14.316 14.316c0.55469 0.55469 0.86719 1.3086 0.86719 2.0938s-0.3125 1.5391-0.86719 2.0938l-14.316 14.316c-0.55469 0.55469-1.3086 0.86719-2.0938 0.86719s-1.5391-0.3125-2.0938-0.86719l-14.316-14.316c-0.55469-0.55469-0.86719-1.3086-0.86719-2.0938s0.3125-1.5391 0.86719-2.0938l14.316-14.316c0.55469-0.55469 1.3086-0.86719 2.0938-0.86719s1.5391 0.3125 2.0938 0.86719z"/></clipPath>
    <clipPath id="b"><path d="m0.375 0.375h34.555v34.555h-34.555z"/></clipPath>
    <clipPath id="d"><path d="m19.746 1.2422 14.316 14.316c0.55469 0.55469 0.86719 1.3086 0.86719 2.0938s-0.3125 1.5391-0.86719 2.0938l-14.316 14.316c-0.55469 0.55469-1.3086 0.86719-2.0938 0.86719s-1.5391-0.3125-2.0938-0.86719l-14.316-14.316c-0.55469-0.55469-0.86719-1.3086-0.86719-2.0938s0.3125-1.5391 0.86719-2.0938l14.316-14.316c0.55469-0.55469 1.3086-0.86719 2.0938-0.86719s1.5391 0.3125 2.0938 0.86719z"/></clipPath>
    <linearGradient id="e" x1="128" x2="128" y1="8.4831" y2="247.52" gradientTransform="matrix(.14456 0 0 .14456 -.85197 -.85197)" gradientUnits="userSpaceOnUse">
      <stop stop-color="${fillColor}" offset="0"/>
      <stop stop-color="${fillColor}" offset="1"/>
    </linearGradient>
    <clipPath id="a"><rect width="35" height="35"/></clipPath>
  </defs>

  <g clip-path="url(#c)">
    <g clip-path="url(#f)">
      <g transform="translate(1 1)">
        <g clip-path="url(#a)">
          <g clip-path="url(#b)">
            <g clip-path="url(#d)">
              <path d="m0.375 0.375v34.555h34.555v-34.555z" fill="url(#e)"/>
            </g>
          </g>
        </g>
      </g>
      <path transform="matrix(.74013 0 0 .74013 .14803 .14803)" d="m27.83 2.8294 19.343 19.343c0.74944 0.74944 1.1717 1.7681 1.1717 2.8289 0 1.0608-0.42222 2.0794-1.1717 2.8289l-19.343 19.343c-0.74944 0.74944-1.7681 1.1717-2.8289 1.1717s-2.0794-0.42222-2.8289-1.1717l-19.343-19.343c-0.74944-0.74944-1.1717-1.7681-1.1717-2.8289 0-1.0608 0.42222-2.0794 1.1717-2.8289l19.343-19.343c0.74944-0.74944 1.7681-1.1717 2.8289-1.1717s2.0794 0.42222 2.8289 1.1717z" fill="none" stroke="${fillColor}" stroke-width="2"/>
    </g>
  </g>
<g transform="scale(0.9)" transform-origin="center">
  <path d="m23.941 24.816c0.25 0.21094 0.28125 0.58203 0.054688 0.81641-1.0195 1.0547-2.3125 1.8164-3.7344 2.2031-1.6172 0.43359-3.3281 0.35937-4.8984-0.21094-1.5742-0.57031-2.9336-1.6094-3.8945-2.9805-0.96094-1.3711-1.4766-3-1.4766-4.6758-0.003907-1.6719 0.51172-3.3047 1.4688-4.6758 0.95703-1.3711 2.3164-2.4141 3.8867-2.9883 1.5703-0.57422 3.2812-0.64844 4.8984-0.21875 1.4258 0.38281 2.7188 1.1406 3.7422 2.1953 0.22656 0.23438 0.19141 0.60547-0.058593 0.81641-0.24609 0.20703-0.61719 0.17578-0.84766-0.054687-0.86719-0.87109-1.9492-1.5-3.1406-1.8164-1.3828-0.37109-2.8438-0.30469-4.1914 0.1875-1.3438 0.48828-2.5039 1.3828-3.3242 2.5547-0.82031 1.1719-1.2578 2.5703-1.2578 4 0.003906 1.4297 0.44531 2.8281 1.2656 4 0.82422 1.1719 1.9844 2.0586 3.332 2.5469 1.3438 0.48828 2.8047 0.55078 4.1875 0.17969 1.1914-0.32031 2.2734-0.94922 3.1367-1.8203 0.23047-0.23047 0.60156-0.26562 0.85156-0.058594z" fill="${color}"/>
  <path d="m16.512 16.457c0-0.35938 0.28906-0.64844 0.64453-0.64844 0.35938 0 0.64844 0.28906 0.64844 0.64844v3.0586l2.2695 2.4297c0.24219 0.26172 0.23047 0.67188-0.03125 0.91406s-0.67188 0.23047-0.91406-0.03125l-2.3984-2.5664c-0.13672-0.14453-0.21484-0.33594-0.21875-0.53906z" fill="${color}"/>
  <path d="m16.781 8.8789h2.7188c0.19531 0 0.36328 0.070313 0.50391 0.21094 0.13672 0.13672 0.20703 0.30469 0.20703 0.50391 0 0.19531-0.070313 0.36328-0.20703 0.50391-0.14062 0.13672-0.30859 0.20703-0.50391 0.20703h-2.7188c-0.19531 0-0.36328-0.070313-0.5-0.20703-0.14062-0.14062-0.21094-0.30859-0.21094-0.50391 0-0.19922 0.070313-0.36719 0.21094-0.50391 0.13672-0.14062 0.30469-0.21094 0.5-0.21094z" fill="${color}"/>
  <path d="m24.93 22.609c-0.24609 0.26172-0.65625 0.26953-0.91797 0.023437l-2.1523-2.0508c-0.039063-0.039062-0.070313-0.074219-0.10156-0.11719-0.11719-0.11719-0.1875-0.27734-0.1875-0.45703 0-0.12891 0.039063-0.24609 0.10156-0.34766 0.042969-0.097656 0.10547-0.1875 0.1875-0.26562l2.1523-2.0547c0.26172-0.24609 0.67188-0.23438 0.91797 0.023437 0.24609 0.25781 0.23437 0.66797-0.023438 0.91406l-1.1367 1.082h3.3867c0.35547 0 0.64453 0.29297 0.64453 0.64844 0 0.35938-0.28906 0.64844-0.64453 0.64844h-3.3438l1.0938 1.0391c0.25781 0.24609 0.26953 0.65625 0.023438 0.91406z" fill="${color}"/>
  </g>
   </svg>`;
    }
    if (!svg) {
      return image;
    } else {
      return WorkflowService.svgToImageURL(svg);
    }
  }

  // given a color value, return an array of ten tints in 10% increments
  calculateShades(colorValue: string) {
    if (this.theme !== 'dark') {
      return this.calculate(colorValue, this.rgbShade).concat("000000");
    } else {
      return this.calculate(colorValue, this.rgbTint).concat("ffffff");
    }
  }

  // take a hex color string and produce a list of 10 tints or shades of that color
  // shadeOrTint should be either `rgbShade` or `rgbTint`, as defined above
  // this allows us to use `calculate` for both shade and tint
  private calculate(colorValue: string, shadeOrTint: any) {
    let color = this.hexToRGB(colorValue);
    let shadeValues = [];
    for (let i = 1; i < 9; i++) {
      shadeValues[i - 1] = '#' + this.rgbToHex(shadeOrTint(color, i));
    }
    return shadeValues;
  }

  // convert a hex string into an object with red, green, blue numeric properties
  // '501214' => { red: 80, green: 18, blue: 20 }
  private hexToRGB(colorValue: any) {
    return {
      red: parseInt(colorValue.substr(0, 2), 16),
      green: parseInt(colorValue.substr(2, 2), 16),
      blue: parseInt(colorValue.substr(4, 2), 16)
    }
  }

  // convert one of our rgb color objects to a full hex color string
  // { red: 80, green: 18, blue: 20 } => '501214'
  private rgbToHex(rgb: any) {
    return this.intToHex(rgb.red) + this.intToHex(rgb.green) + this.intToHex(rgb.blue);
  }

  // convert an integer to a 2-char hex string
  // for sanity, round it and ensure it is between 0 and 255
  // 43 => '2b'
  private intToHex(rgbint: any) {
    return this.pad(Math.min(Math.max(Math.round(rgbint), 0), 255).toString(16), 2);
  }

  // pad a hexadecimal string with zeros if it needs it
  private pad(number: string, length: number) {
    let str = '' + number;
    while (str.length < length) {
      str = '0' + str;
    }
    return str;
  }

  // shade one of our rgb color objects to a distance of i*10%
  // ({ red: 80, green: 18, blue: 20 }, 1) => { red: 72, green: 16, blue: 18 }
  private rgbShade(rgb: any, i: any) {
    return {
      red: rgb.red * (1 - 0.1 * i),
      green: rgb.green * (1 - 0.1 * i),
      blue: rgb.blue * (1 - 0.1 * i)
    }
  }

  // tint one of our rgb color objects to a distance of i*10%
  // ({ red: 80, green: 18, blue: 20 }, 1) => { red: 98, green: 42, blue: 44 }
  private rgbTint(rgb: any, i: any) {
    return {
      red: rgb.red + (255 - rgb.red) * i * 0.1,
      green: rgb.green + (255 - rgb.green) * i * 0.1,
      blue: rgb.blue + (255 - rgb.blue) * i * 0.1
    }
  }

  init(theme: string, graph: any, colorCode: any = null): void {
    if (sessionStorage['preferences']) {
      this.preferences = JSON.parse(sessionStorage['preferences']);
    }
    mxOutline.prototype.border = 8;
    mxOutline.prototype.sizerSize = 10;
    mxOutline.prototype.labelsVisible = true;
    mxOutline.prototype.updateOnPan = true;
    this.theme = theme;
    WorkflowService.installTooltipGuards(graph);
    WorkflowService.setStyleToSymbol('fork', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('join', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('forkList', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeForkList', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('lock', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeLock', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('expectNotices', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('postNotices', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('consumeNotices', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeConsumeNotices', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('stickySubagent', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeStickySubagent', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('options', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeOptions', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('segment', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeSegment', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('admissionTime', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('closeAdmissionTime', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('finish', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('fail', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('break', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('sleep', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('prompt', colorCode, theme, graph);
    WorkflowService.setStyleToSymbol('addOrder', colorCode, theme, graph);

    WorkflowService.setStyleToVertex('job', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('if', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('when', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('cycle', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('elseWhen', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('retry', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('try', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('caseWhen', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('catch', colorCode, theme, graph);
    WorkflowService.setStyleToVertex('dashRectangle', colorCode, theme, graph);

    const style = graph.getStylesheet().getDefaultVertexStyle();
    style[mxConstants.STYLE_PERIMETER] = 'rectanglePerimeter';
    style[mxConstants.STYLE_SHAPE] = 'rectangle';
    style.fontSize = '12';
    graph.getStylesheet().putDefaultVertexStyle(style);


    const expectStyle: any = {};
    expectStyle.shape = 'offPageConnector';
    expectStyle.strokeColor = '#999';
    expectStyle.fillColor = '#e0ffe0';
    expectStyle.gradientColor = '#fff';

    const postStyle: any = {};
    postStyle.shape = 'offPageConnector';
    postStyle.strokeColor = '#999';
    postStyle.fillColor = '#ffffe0';
    postStyle.gradientColor = '#fff';
    postStyle.direction = 'west';

    const symbolStyle: any = {};
    symbolStyle.shape = 'image';
    symbolStyle.perimeter = 'rhombusPerimeter';
    symbolStyle.verticalAlign = 'top';
    symbolStyle.verticalLabelPosition = 'bottom';

    const ellipseStyle: any = {};
    ellipseStyle.shape = 'ellipse';
    ellipseStyle.perimeter = 'ellipsePerimeter';
    ellipseStyle.fillColor = 'transparent';

    const orderStyle: any = {};
    orderStyle.shape = 'ellipse';
    orderStyle.perimeter = 'ellipsePerimeter';
    orderStyle[mxConstants.STYLE_ROUNDED] = true;
    orderStyle.strokeColor = '#ff944b';
    orderStyle.fillColor = '#ff944b';
    orderStyle.gradientColor = '#fff';

    if (theme === 'dark') {
      style.fontColor = '#fafafa';
      style.strokeColor = '#fafafa';
      symbolStyle.fontColor = '#fafafa';
      expectStyle.gradientColor = '#333';
      expectStyle.strokeColor = '#e0ffe0';
      postStyle.gradientColor = '#333';
      postStyle.strokeColor = '#ffffe0';
      orderStyle.gradientColor = '#333';
    } else {
      style.fontColor = '#3d464d';
      symbolStyle.fontColor = '#3d464d';
    }

    graph.getStylesheet().putCellStyle('expect', expectStyle);
    graph.getStylesheet().putCellStyle('post', postStyle);
    graph.getStylesheet().putCellStyle('symbol', symbolStyle);
    graph.getStylesheet().putCellStyle('ellipse', ellipseStyle);
    graph.getStylesheet().putCellStyle('order', orderStyle);

    const style2 = graph.getStylesheet().getDefaultEdgeStyle();
    style2[mxConstants.STYLE_ROUNDED] = this.preferences.edgeRounded;
    style2.shape = 'connector';
    style2.fontSize = '10';
    style2.verticalAlign = 'center';
    style2.edgeStyle = 'orthogonalEdgeStyle';
    style2.endArrow = 'classic';

    if (theme === 'dark') {
      style2.fontColor = '#ffffff';
      style2.strokeColor = '#ffffff';
      if (this.preferences.theme === 'blue-lt') {
        style2.labelBackgroundColor = 'rgba(70, 82, 95, 0.6)';
      } else if (this.preferences.theme === 'blue') {
        style2.labelBackgroundColor = 'rgba(50, 70, 90, 0.61)';
      } else if (this.preferences.theme === 'cyan') {
        style2.labelBackgroundColor = 'rgba(29, 29, 28, 0.6)';
      } else if (this.preferences.theme === 'grey') {
        style2.labelBackgroundColor = 'rgba(78, 84, 92, 0.62)';
      } else {
        style2.labelBackgroundColor = 'rgba(29, 29, 28, 0.7)';
      }
      mxGraph.prototype.collapsedImage = new mxImage('./assets/mxgraph/images/collapsed-white.png', 12, 12);
      mxGraph.prototype.expandedImage = new mxImage('./assets/mxgraph/images/expanded-white.png', 12, 12);
    } else {
      style2.strokeColor = 'grey';
      style2.fontColor = '#3d464d';
      style2.labelBackgroundColor = '#fff';
      mxGraph.prototype.collapsedImage = new mxImage('./assets/mxgraph/images/collapsed.png', 12, 12);
      mxGraph.prototype.expandedImage = new mxImage('./assets/mxgraph/images/expanded.png', 12, 12);
    }
    graph.getStylesheet().putCellStyle('edgeStyle', style2);
  }

  convertTryInstruction(instruction: any): void {
    const catchObj = clone(instruction.catch);
    const label = clone(instruction.label);
    instruction.try = {
      instructions: instruction.instructions
    };
    delete instruction['instructions'];
    delete instruction['catch'];
    delete instruction['label'];
    instruction.catch = catchObj;
    instruction.label = label;
  }

  convertRetryToTryCatch(instruction: any): void {
    instruction.try = {
      instructions: instruction.instructions
    };
    instruction.catch = {
      instructions: [
        {
          TYPE: 'Retry'
        }
      ]
    };
    if (typeof instruction.retryDelays === 'string') {
      instruction.retryDelays = instruction.retryDelays.split(',').map((num: number) => {
        return Number(num);
      });
      instruction.retryDelays = instruction.retryDelays.filter((num: number) => !isNaN(num));
    }
    const catchObj = clone(instruction.catch);
    const retryDelays = clone(instruction.retryDelays);
    const maxTries = clone(instruction.maxTries);
    const label = clone(instruction.label);
    delete instruction['instructions'];
    delete instruction['catch'];
    delete instruction['retryDelays'];
    delete instruction['maxTries'];
    delete instruction['label'];
    instruction.catch = catchObj;
    instruction.label = label;
    if (maxTries || maxTries === 0) {
      instruction.maxTries = parseInt(maxTries, 10);
    }
    if (retryDelays && retryDelays.length > 0) {
      instruction.retryDelays = retryDelays;
    }
  }

  convertCases(instruction: any): void {
    instruction.cases = [];
    instruction.instructions?.forEach(inst => {
      if (inst.TYPE === 'When') {
        instruction.cases.push({predicate: inst.predicate, then: {instructions: inst.instructions || []}})
      } else if (inst.TYPE === 'ElseWhen') {
        instruction.else = {instructions: inst.instructions || []};
      }
    });
    delete instruction.instructions;
  }

  isValidObject(v: string): boolean {
    if (!v.match(/[!?~'"}\[\]{@:;#\/\\^$%\^\&*\)\(+=]/) && /^(?!\.)(?!.*\.$)(?!.*?\.\.)/.test(v) && /^(?!-)(?!.*--)/.test(v)
      && !v.substring(0, 1).match(/[-]/) && !v.substring(v.length - 1).match(/[-]/) && !/\s/.test(v)) {
      return !/^(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|double|do|else|enum|extends|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|native|new|package|private|protected|public|return|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|try|void|volatile|while)$/.test(v);
    } else {
      return false;
    }
  }

  isValidTag(v: string): boolean {
    if (
      !v.match(/[!?~'"}\[\]{@;#\/\\^$%\^\&*\)\(+=]/) &&
      /^(?!\.)(?!.*\.$)(?!.*?\.\.)/.test(v) &&
      /^(?!-)(?!.*--)/.test(v) &&
      !v.substring(0, 1).match(/[-]/) &&
      !v.substring(v.length - 1).match(/[-]/) &&
      !/\s/.test(v)
    ) {
      return !/^(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|double|do|else|enum|extends|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|native|new|package|private|protected|public|return|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|try|void|volatile|while)$/.test(v);
    } else {
      return false;
    }
  }


  isValidLabel(v: string): boolean {
    return !v.match(/[?~'"}\[\]{@;\/\\^%\^\&*\)\(+=]/) && /^(?!\.)(?!.*\.$)(?!.*?\.\.)/.test(v) && /^(?!-)(?!.*--)/.test(v)
      && !v.substring(0, 1).match(/[-,/|:!#$]/) && !v.substring(v.length - 1).match(/[-,/|:!#$]/) && !/\s/.test(v);
  }

  validateFields(value: any, type: string): boolean {
    if (value) {
      if (value.defaultArguments && isEmpty(value.defaultArguments)) {
        delete value['defaultArguments'];
      }
      if (type === 'Job') {
        if (isEmpty(value.admissionTimeScheme) ||
          ((!value.admissionTimeScheme.periods || value.admissionTimeScheme.periods.length === 0) &&
            (!value.admissionTimeScheme.restrictedSchemes || value.admissionTimeScheme.restrictedSchemes.length === 0))) {
          delete value['admissionTimeScheme'];
        }
        if (!value.executable || (!value.executable.className && ((value.executable.TYPE === 'InternalExecutable' || value.executable.TYPE === 'Java') && value.executable.internalType !== 'JavaScript_Graal' && value.executable.internalType !== 'Python_Graal'))
          || (!value.executable.script && (value.executable.TYPE === 'ShellScriptExecutable' || value.executable.TYPE === 'JavaScript' || value.executable.TYPE === 'Python' || value.executable.internalType === 'JavaScript_Graal' || value.executable.internalType === 'Python_Graal')) || !value.agentName) {
          return false;
        }
        if (value.executable && value.executable.login && value.executable.login.withUserProfile && !value.executable.login.credentialKey) {
          return false;
        }
      }
      if (type === 'ExpectNotices' || type === 'PostNotices' || type === 'ConsumeNotices') {
        if (!value.noticeBoardNames) {
          return false;
        } else if (type === 'PostNotices' && typeof value.noticeBoardNames == 'string') {
          value.noticeBoardNames = value.noticeBoardNames.split(',');
        }
      }
      if (type === 'AddOrder') {
        if (!value.workflowName) {
          return false;
        }
      }
      if (type === 'Lock') {
        if (!value.count) {
          delete value['count'];
        }
        if (!value.lockName) {
          return false;
        }
      }
      if (type === 'StickySubagent') {
        if (!value.agentName) {
          return false;
        }
      }

      if (type === 'Node') {
        if (!value.label || value.label === '' || value.label == 'null' || value.label == 'undefined') {
          return false;
        } else if (value.label && !this.isValidLabel(value.label)) {
          value.label = '';
          return false;
        }
        if (!this.isValidObject(value.jobName)) {
          return false;
        }
      }

      if (type === 'Fail') {
        if (value.uncatchable && value.uncatchable != 'null' && value.uncatchable != 'undefined' && typeof value.uncatchable === 'string') {
          value.uncatchable = value.uncatchable == 'true';
        } else {
          delete value['uncatchable'];
        }
      }

      if (type === 'Finish') {
        if (value.unsuccessful && value.unsuccessful != 'null' && value.unsuccessful != 'undefined' && typeof value.unsuccessful === 'string') {
          value.unsuccessful = value.unsuccessful == 'true';
        } else {
          delete value['unsuccessful'];
        }
      }

      if (type === 'ForkList') {
        if (!value.children) {
          return false;
        }
      }

      if (type === 'Fork') {
        if (!value.branches || value.branches.length < 2) {
          return false;
        }
        for (let i = 0; i < value.branches.length; i++) {
          if (!value.branches[i].id) {
            return false;
          } else {
            if (!this.isValidObject(value.branches[i].id)) {
              return false;
            }
          }
        }
      }

      this.checkReturnCodes(value);
      if (value.returnCode && value.returnCode != 'null' && value.returnCode != 'undefined' && typeof value.returnCode === 'string') {
        value.returnCode = parseInt(value.returnCode, 10);
        if (isNaN(value.returnCode)) {
          delete value['returnCode'];
        }
      } else {
        delete value['returnCode'];
      }

      if (value.timeout1) {
        delete value['timeout1'];
      }
      if (value.graceTimeout1) {
        delete value['graceTimeout1'];
      }
      if (typeof value.taskLimit === 'string') {
        value.taskLimit = parseInt(value.taskLimit, 10);
        if (isNaN(value.taskLimit)) {
          value.taskLimit = 1;
        }
      }
      if (typeof value.timeout === 'string') {
        value.timeout = parseInt(value.timeout, 10);
        if (isNaN(value.timeout)) {
          delete value['timeout'];
        }
      }
      if (typeof value.graceTimeout === 'string') {
        value.graceTimeout = parseInt(value.graceTimeout, 10);
        if (isNaN(value.graceTimeout)) {
          delete value['graceTimeout'];
        }
      }
    }
    return true;
  }

  checkReturnCodes(obj: any): void {
    if (obj.executable && obj.executable.returnCodeMeaning) {
      if (obj.executable.TYPE === 'ShellScriptExecutable') {
        if (obj.executable.returnCodeMeaning.success === '') {
          delete obj.executable.returnCodeMeaning['success'];
        }
        if (obj.executable.returnCodeMeaning.failure === '') {
          delete obj.executable.returnCodeMeaning['failure'];
        }

        if (obj.executable.returnCodeMeaning.success == 0 || obj.executable.returnCodeMeaning.success == '0') {
          delete obj.executable.returnCodeMeaning['failure'];
        }
        if (obj.executable.returnCodeMeaning.failure == 0 || obj.executable.returnCodeMeaning.failure == '0') {
          delete obj.executable.returnCodeMeaning['success'];
        }

        if (typeof obj.executable.returnCodeMeaning.success == 'string') {
          delete obj.executable.returnCodeMeaning['failure'];
        } else if (typeof obj.executable.returnCodeMeaning.failure == 'string') {
          delete obj.executable.returnCodeMeaning['success'];
        }
      } else {
        delete obj.executable.returnCodeMeaning.success;
        delete obj.executable.returnCodeMeaning['failure'];
      }
      if (obj.executable.returnCodeMeaning.warning === '') {
        delete obj.executable.returnCodeMeaning['warning'];
      }

    }
    if (obj.executable) {
      if (isEmpty(obj.executable.returnCodeMeaning)) {
        delete obj.executable['returnCodeMeaning'];
      }
    }
  }

  checkEmptyObjects(mainJson: any, cb: any): void {
    function recursive(json: any) {
      if (json.instructions) {
        json.instructions = json.instructions.filter((item: any) => item != null);
        for (let x = 0; x < json.instructions.length; x++) {
          if (json.instructions[x].instructions) {
            recursive(json.instructions[x]);
          }
          if (json.instructions[x].catch) {
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              recursive(json.instructions[x].catch);
            }
          }
          if (json.instructions[x].then) {
            if (json.instructions[x].then.instructions) {
              recursive(json.instructions[x].then);
            } else {
              delete json.instructions[x].then;
            }
          }
          if (json.instructions[x].else) {
            if (json.instructions[x].else.instructions) {
              recursive(json.instructions[x].else);
            } else {
              delete json.instructions[x].else;
            }
          }

          if (json.instructions[x].branches) {
            json.instructions[x].branches = json.instructions[x].branches.filter((branch: any) => {
              return (branch.instructions && branch.instructions.length > 0);
            });
            if (json.instructions[x].branches.length > 0) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                if (json.instructions[x].branches[i]) {
                  recursive(json.instructions[x].branches[i]);
                }
              }
            }
          }
        }
      }
    }

    recursive(mainJson);
    if (cb) {
      cb();
    }
  }

  convertTryToRetry(mainJson: any, cb: any, jobs: any = {}, countObj: any, isSkip = false): void {
    this.coreService.convertTryToRetry(mainJson, null, '', false, null, {
      cb, jobs, countObj, isSkip
    });
  }

  createWorkflow(mainJson: any, editor: any, mapObj: any): void {
    mapObj.nodeMap = new Map();
    if (mapObj.vertixMap) {
      mapObj.vertixMap = new Map();
    }
    const isGraphView = mapObj.graphView;
    const colorCode = mapObj.colorCode;
    const useString = mapObj.useString;
    let boardType: any;
    let boardNames: any;
    let objectName: any;
    if (mapObj.cell) {
      boardType = mapObj.cell.value.tagName;
      objectName = mapObj.cell.getAttribute('noticeBoardNames') || mapObj.workflowName;
      if (objectName) {
        if (mapObj.cell.value.tagName === 'PostNotices') {
          boardNames = objectName.split(',');
        } else if (mapObj.cell.value.tagName === 'ExpectNotices' || mapObj.cell.value.tagName === 'ConsumeNotices') {
          boardNames = this.coreService.convertExpToArray(objectName);
        }
      }
    }

    const graph = editor.graph;
    const self = this;
    const doc = mxUtils.createXmlDocument();
    const vertexMap = new Map();
    const defaultParent = graph.getDefaultParent();

    let isFound = false;
    let jobMap = mapObj.jobMap;
    const arrayOfJobs = jobMap ? Array.from(jobMap.keys()) : [];

    function connectWithDummyNodes(json: any): void {
      if (json.instructions && json.instructions.length > 0) {
        const _node = doc.createElement('Process');
        _node.setAttribute('title', 'start');
        const v1 = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.START_END_SIZE, WorkflowService.START_END_SIZE, 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;dashed=1;shadow=0;opacity=70' + (colorCode ? ';strokeColor=' + colorCode : ';'));

        let wf: any;
        if (isGraphView && colorCode && colorCode !== '#90C7F5') {
          const node1 = doc.createElement('Workflow');
          const workflowName = mainJson.path.substring(mainJson.path.lastIndexOf('/') + 1);
          node1.setAttribute('workflowName', workflowName);
          node1.setAttribute('path', mainJson.path);
          wf = graph.insertVertex(defaultParent, null, node1, 0, 0, 160, 40, WorkflowService.setStyleToVertex('', colorCode, self.theme, null));
          let isConnect = true;
          if (mapObj.addOrderdMap && mapObj.addOrderdMap.has(workflowName)) {
            let arr = mapObj.addOrderdMap.get(workflowName);
            arr = JSON.parse(arr);
            arr.forEach((id: any) => {
              const vert = graph.getModel().getCell(id);
              if (vert && vert.value.tagName === 'AddOrder') {
                connectInstruction(vert, wf, '', '', defaultParent);
                isConnect = false;
              }
            });
          }

          if (isConnect) {
            connectInstruction(v1, wf, '', '', defaultParent);
          } else {
            graph.removeCells([v1]);
          }
        }

        const start = vertexMap.get(json.instructions[0].uuid);
        const last = json.instructions[json.instructions.length - 1];
        if (wf) {
          connectInstruction(wf, start, '', '', defaultParent);
        } else {
          connectInstruction(v1, start, '', '', defaultParent);
        }
        if (mapObj.cell && !isFound && wf && boardType !== 'AddOrder' && boardType !== 'PostNotices' && boardType !== 'ExpectNotices' && boardType !== 'ConsumeNotices') {
          connectInstruction(wf, mapObj.cell, '', '', defaultParent);
        }
        if (last.TYPE !== 'ImplicitEnd') {
          let end = vertexMap.get(last.uuid);
          if (self.isInstructionCollapsible(last.TYPE)) {
            const targetId = mapObj.nodeMap.get(last.id);
            if (targetId) {
              end = graph.getModel().getCell(targetId);
            }
          }
          const _node2 = doc.createElement('Process');
          _node2.setAttribute('title', 'end');
          const v2 = graph.insertVertex(defaultParent, null, _node2, 0, 0, WorkflowService.START_END_SIZE, WorkflowService.START_END_SIZE, 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;dashed=1;shadow=0;opacity=70' + (colorCode ? ';strokeColor=' + colorCode : ';'));
          connectInstruction(end, v2, '', '', defaultParent);
        }
      }
    }

    function recursive(json: any, type: any, parent: any, path: string, versionId: string): void {
      if (json.instructions) {
        let v1, endNode;
        for (let x = 0; x < json.instructions.length; x++) {
          let v2;
          const _node = doc.createElement(json.instructions[x].TYPE);
          if (json.instructions[x].position) {
            _node.setAttribute('position', useString ? json.instructions[x].positionString : JSON.stringify(json.instructions[x].position));
          }
          if (json.instructions[x].state && json.instructions[x].state._text) {
            _node.setAttribute('state', JSON.stringify(json.instructions[x].state));
          }
          _node.setAttribute('versionId', versionId);
          _node.setAttribute('path', path);
          if (!json.instructions[x].uuid) {
            json.instructions[x].uuid = self.coreService.create_UUID();
          }
          if (json.instructions[x].label !== undefined) {
            _node.setAttribute('label', json.instructions[x].label);
          }
          _node.setAttribute('uuid', json.instructions[x].uuid);
          if (json.instructions[x].TYPE === 'Job') {
            _node.setAttribute('jobName', json.instructions[x].jobName);
            if (json.instructions[x].documentationName !== undefined) {
              _node.setAttribute('documentationName', json.instructions[x].documentationName);
            }

            if (json.instructions[x].defaultArguments && typeof json.instructions[x].defaultArguments === 'object') {
              _node.setAttribute('defaultArguments', JSON.stringify(json.instructions[x].defaultArguments));
            }
            if (jobMap && jobMap.get(json.instructions[x].jobName) == '2') {
              let _colorCode = self.calculateShades('90C7F5')[arrayOfJobs.indexOf(json.instructions[x].jobName)];
              v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.JOB_WIDTH, WorkflowService.JOB_HEIGHT, WorkflowService.setStyleToVertex('job', _colorCode, self.theme));
            } else {
              v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.JOB_WIDTH, WorkflowService.JOB_HEIGHT, isGraphView ? WorkflowService.setStyleToVertex('job', colorCode, self.theme) : 'job');
            }
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
          } else if (json.instructions[x].TYPE === 'Finish') {
            _node.setAttribute('displayLabel', 'finish');
            if (json.instructions[x].message !== undefined) {
              _node.setAttribute('message', json.instructions[x].message);
            }
            if (json.instructions[x].unsuccessful !== undefined) {
              _node.setAttribute('unsuccessful', json.instructions[x].unsuccessful);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('finish', colorCode, self.theme) : 'finish');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
          } else if (json.instructions[x].TYPE === 'Fail') {
            _node.setAttribute('displayLabel', 'fail');
            const outcome = json.instructions[x].outcome || {returnCode: 0};
            _node.setAttribute('outcome', JSON.stringify(outcome));
            if (json.instructions[x].message !== undefined) {
              _node.setAttribute('message', json.instructions[x].message);
            }
            if (json.instructions[x].uncatchable !== undefined) {
              _node.setAttribute('uncatchable', json.instructions[x].uncatchable);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('fail', colorCode, self.theme) : 'fail');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
          } else if (json.instructions[x].TYPE === 'Break') {
            _node.setAttribute('displayLabel', 'break');
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('break', colorCode, self.theme) : 'break');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
          } else if (json.instructions[x].TYPE === 'Sleep') {
            _node.setAttribute('displayLabel', 'sleep');
            if (json.instructions[x].duration !== undefined) {
              _node.setAttribute('duration', json.instructions[x].duration);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('sleep', colorCode, self.theme) : 'sleep');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
          } else if (json.instructions[x].TYPE === 'AddOrder') {
            _node.setAttribute('displayLabel', 'addOrder');
            if (json.instructions[x].arguments !== undefined) {
              _node.setAttribute('arguments', JSON.stringify(json.instructions[x].arguments));
            }
            if (json.instructions[x].tags !== undefined) {
              _node.setAttribute('tags', JSON.stringify(json.instructions[x].tags));
            }
            if (json.instructions[x].workflowName !== undefined) {
              _node.setAttribute('workflowName', json.instructions[x].workflowName);
            }
            if (json.instructions[x].remainWhenTerminated !== undefined) {
              _node.setAttribute('remainWhenTerminated', json.instructions[x].remainWhenTerminated);
            }
            if (json.instructions[x].forceJobAdmission !== undefined) {
              _node.setAttribute('forceJobAdmission', json.instructions[x].forceJobAdmission);
            }
            if (json.instructions[x].startPosition !== undefined && isArray(json.instructions[x].startPosition)) {
              _node.setAttribute('startPosition', JSON.stringify(json.instructions[x].startPosition));
            }
            if (json.instructions[x].endPositions !== undefined && isArray(json.instructions[x].endPositions)) {
              _node.setAttribute('endPositions', JSON.stringify(json.instructions[x].endPositions));
            }

            if (json.instructions[x].blockPosition !== undefined && json.instructions[x].blockPosition) {
              if (isArray(json.instructions[x].blockPosition)) {
                _node.setAttribute('blockPosition', JSON.stringify(json.instructions[x].blockPosition));
              } else {
                _node.setAttribute('blockPosition', (json.instructions[x].blockPosition));
              }
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('addOrder', colorCode, self.theme) : 'addOrder');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (mapObj.addOrderdMap) {
              let arr: any = [];
              if (mapObj.addOrderdMap.has(json.instructions[x].workflowName)) {
                arr = arr.concat(JSON.parse(mapObj.addOrderdMap.get(json.instructions[x].workflowName)));
              } else {
                arr.push(v1.id);
              }
              mapObj.addOrderdMap.set(json.instructions[x].workflowName, JSON.stringify(arr));
            }
            if (json.instructions[x].workflowName && objectName === json.instructions[x].workflowName) {
              isFound = true;
              if (mapObj.cell) {
                connectInstruction(v1, mapObj.cell, objectName, '', mapObj.cell.parent);
              }
            }
          } else if (json.instructions[x].TYPE === 'PostNotices') {
            _node.setAttribute('displayLabel', 'postNotices');
            if (json.instructions[x].noticeBoardNames !== undefined) {
              _node.setAttribute('noticeBoardNames', isArray(json.instructions[x].noticeBoardNames) ? json.instructions[x].noticeBoardNames.join(',') : json.instructions[x].noticeBoardNames);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('postNotices', colorCode, self.theme) : 'postNotices');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if ((boardType === 'ConsumeNotices' || boardType === 'ExpectNotices') && (json.instructions[x].noticeBoardNames && objectName === json.instructions[x].noticeBoardNames.join(',') ||
              (json.instructions[x].noticeBoardNames.filter((o1: any) => boardNames.some((o2: any) => o1 === o2))))) {
              connectInstruction(v1, mapObj.cell, objectName, '', mapObj.cell.parent);
            }
          } else if (json.instructions[x].TYPE === 'Prompt') {
            _node.setAttribute('displayLabel', 'prompt');
            if (json.instructions[x].question !== undefined) {
              _node.setAttribute('question', json.instructions[x].question);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('prompt', colorCode, self.theme) : 'prompt');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
          } else if (json.instructions[x].TYPE === 'ImplicitEnd' || json.instructions[x].TYPE === 'CycleEnd' || json.instructions[x].TYPE === 'ForkListEnd' || json.instructions[x].TYPE === 'Join' || json.instructions[x].TYPE === 'WhenEnd' || json.instructions[x].TYPE === 'CaseEnd' || json.instructions[x].TYPE === 'ElseEnd') {
            _node.setAttribute('displayLabel', 'end');
            if ((type || (json.instructions[x].TYPE === 'ForkListEnd') || json.instructions[x].TYPE === 'CycleEnd') && useString) {
              v1 = null;
            } else {
              v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.START_END_SIZE, WorkflowService.START_END_SIZE, 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;dashed=1;shadow=0;opacity=70' + (colorCode ? ';strokeColor=' + colorCode : ';'));
              if (mapObj.vertixMap && json.instructions[x].position) {
                mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
              }
            }
          } else if (json.instructions[x].TYPE === 'ExpectNotices') {
            _node.setAttribute('displayLabel', 'expectNotices');
            if (json.instructions[x].noticeBoardNames !== undefined) {
              _node.setAttribute('noticeBoardNames', json.instructions[x].noticeBoardNames);
            }
            if (json.instructions[x].whenNotAnnounced !== undefined) {
              _node.setAttribute('whenNotAnnounced', json.instructions[x].whenNotAnnounced);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('expectNotices', colorCode, self.theme) : 'expectNotices');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].noticeBoardNames) {
              let arr = self.coreService.convertExpToArray(json.instructions[x].noticeBoardNames);
              if (boardType === 'PostNotices' && (objectName === json.instructions[x].noticeBoardNames || (arr.filter(o1 => boardNames.some((o2: any) => o1 === o2))))) {
                connectInstruction(mapObj.cell, v1, objectName, '', mapObj.cell.parent);
              }
            }
          } else if (json.instructions[x].TYPE === 'ConsumeNotices') {
            _node.setAttribute('displayLabel', 'consumeNotices');
            if (json.instructions[x].noticeBoardNames !== undefined) {
              _node.setAttribute('noticeBoardNames', json.instructions[x].noticeBoardNames);
            }
            if (json.instructions[x].whenNotAnnounced !== undefined) {
              _node.setAttribute('whenNotAnnounced', json.instructions[x].whenNotAnnounced);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('consumeNotices', colorCode, self.theme) : 'consumeNotices');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'consumeNotices', 'consumeNotices', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'ConsumeNotices');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'ConsumeNotices');
            }
            if (json.instructions[x].noticeBoardNames) {
              let arr = self.coreService.convertExpToArray(json.instructions[x].noticeBoardNames);
              if (boardType === 'PostNotices' && (objectName === json.instructions[x].noticeBoardNames || (arr.filter(o1 => boardNames.some((o2: any) => o1 === o2))))) {
                connectInstruction(mapObj.cell, v1, objectName, '', mapObj.cell.parent);
              }
            }
          } else if (json.instructions[x].TYPE === 'Fork') {
            _node.setAttribute('displayLabel', 'fork');
            if (json.instructions[x].joinIfFailed !== undefined) {
              _node.setAttribute('joinIfFailed', json.instructions[x].joinIfFailed);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('fork', colorCode, self.theme) : 'fork');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].branches) {
              json.instructions[x].branches = json.instructions[x].branches.filter((branch: any) => {
                return (branch.instructions && branch.instructions.length > 0);
              });
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                recursive(json.instructions[x].branches[i], 'branch', v1, path, versionId);
                connectInstruction(v1, vertexMap.get(json.instructions[x].branches[i].instructions[0].uuid), json.instructions[x].branches[i].id, 'branch', v1, json.instructions[x].branches[i].result);
              }
              v2 = joinFork(json.instructions[x].branches, v1, parent);
            } else {
              v2 = joinFork(v1, v1, parent);
            }
          } else if (json.instructions[x].TYPE === 'CaseWhen') {
            _node.setAttribute('displayLabel', 'caseWhen');
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('caseWhen', colorCode, self.theme) : 'caseWhen');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }

            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), '', 'caseWhen', v1);

              v2 = closingNode(json.instructions[x], v1.id, parent, 'CaseWhen');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'CaseWhen');
            }

          } else if (json.instructions[x].TYPE === 'When') {
            _node.setAttribute('displayLabel', 'when');
            _node.setAttribute('predicate', json.instructions[x].predicate);
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('when', colorCode, self.theme) : 'when');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'when', 'when', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'When');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'When');
            }
          } else if (json.instructions[x].TYPE === 'ElseWhen') {
            _node.setAttribute('displayLabel', 'elseWhen');
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('elseWhen', colorCode, self.theme) : 'elseWhen');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'elseWhen', 'elseWhen', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'ElseWhen');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'ElseWhen');
            }
          } else if (json.instructions[x].TYPE === 'ForkList') {
            _node.setAttribute('displayLabel', 'forkList');
            if (json.instructions[x].childToId !== undefined) {
              _node.setAttribute('childToId', json.instructions[x].childToId);
            }
            if (json.instructions[x].joinIfFailed !== undefined) {
              _node.setAttribute('joinIfFailed', json.instructions[x].joinIfFailed);
            }
            if (json.instructions[x].agentName !== undefined) {
              _node.setAttribute('agentName', json.instructions[x].agentName);
            }
            if (json.instructions[x].subagentClusterId !== undefined) {
              _node.setAttribute('subagentClusterId', json.instructions[x].subagentClusterId);
            }
            if (json.instructions[x].subagentClusterIdExpr !== undefined) {
              _node.setAttribute('subagentClusterIdExpr', json.instructions[x].subagentClusterIdExpr);
            }
            if (json.instructions[x].subagentIdVariable !== undefined) {
              _node.setAttribute('subagentIdVariable', json.instructions[x].subagentIdVariable);
            }
            if (json.instructions[x].children !== undefined) {
              _node.setAttribute('children', json.instructions[x].children);
            }
            if (json.instructions[x].result !== undefined) {
              _node.setAttribute('result', JSON.stringify(json.instructions[x].result));
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('forkList', colorCode, self.theme) : 'forkList');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'forkList', 'forkList', v1);
              v2 = joinForkListAndCycle(json.instructions[x], v1.id, parent, 'ForkList');
            } else {
              v2 = joinForkListAndCycle(v1, v1.id, parent, 'ForkList');
            }
          } else if (json.instructions[x].TYPE === 'If') {
            _node.setAttribute('displayLabel', 'if');
            _node.setAttribute('predicate', json.instructions[x].predicate);
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('if', colorCode, self.theme) : 'if');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].then && json.instructions[x].then.instructions && json.instructions[x].then.instructions.length > 0) {
              recursive(json.instructions[x].then, 'endIf', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].then.instructions[0].uuid), 'then', 'then', v1);
            }
            if (json.instructions[x].else && json.instructions[x].else.instructions && json.instructions[x].else.instructions.length > 0) {
              recursive(json.instructions[x].else, 'endIf', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].else.instructions[0].uuid), 'else', 'else', v1);
            }
            v2 = endIf(json.instructions[x], v1, parent);
          } else if (json.instructions[x].TYPE === 'Retry') {
            _node.setAttribute('displayLabel', 'retry');
            _node.setAttribute('maxTries', json.instructions[x].maxTries || (json.instructions[x].maxTries == 0 ? 0 : ''));
            _node.setAttribute('retryDelays', json.instructions[x].retryDelays ? json.instructions[x].retryDelays.toString() : '');
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('retry', colorCode, self.theme) : 'retry');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'retry', 'retry', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'Retry');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'Retry');
            }
          } else if (json.instructions[x].TYPE === 'Lock') {
            _node.setAttribute('displayLabel', 'lock');
            if (typeof json.instructions[x].demands == 'string') {
              json.instructions[x].demands = JSON.parse(json.instructions[x].demands);
            }
            if (json.instructions[x].demands !== undefined) {
              _node.setAttribute('demands', isArray(json.instructions[x].demands) ? JSON.stringify(json.instructions[x].demands) : '[]');
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('lock', colorCode, self.theme) : 'lock');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'lock', 'lock', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'Lock');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'Lock');
            }
          } else if (json.instructions[x].TYPE === 'StickySubagent') {
            _node.setAttribute('displayLabel', 'stickySubagent');
            if (json.instructions[x].agentName !== undefined) {
              _node.setAttribute('agentName', json.instructions[x].agentName);
            }
            if (json.instructions[x].subagentClusterId !== undefined) {
              _node.setAttribute('subagentClusterId', json.instructions[x].subagentClusterId);
            }
            if (json.instructions[x].subagentClusterIdExpr !== undefined) {
              _node.setAttribute('subagentClusterIdExpr', json.instructions[x].subagentClusterIdExpr);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('stickySubagent', colorCode, self.theme) : 'stickySubagent');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'stickySubagent', 'stickySubagent', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'StickySubagent');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'StickySubagent');
            }
          } else if (json.instructions[x].TYPE === 'Options') {
            _node.setAttribute('displayLabel', 'options');
            if (json.instructions[x].stopOnFailure !== undefined) {
              _node.setAttribute('stopOnFailure', json.instructions[x].stopOnFailure);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('options', colorCode, self.theme) : 'options');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'options', 'options', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'Options');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'Options');
            }
          } else if (json.instructions[x].TYPE === 'Segment') {
            _node.setAttribute('displayLabel', 'segment');
            if (json.instructions[x].label) {
              _node.setAttribute('label', json.instructions[x].label);
            }
            const _segInitLabel = json.instructions[x].label || 'segment';
            v1 = graph.insertVertex(parent, null, _node, 0, 0, 2, 2, isGraphView ? WorkflowService.setStyleToSymbol('segment', colorCode, self.theme) : 'segment');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'segment', 'segment', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'Segment');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'Segment');
            }
          } else if (json.instructions[x].TYPE === 'AdmissionTime') {
            _node.setAttribute('displayLabel', 'admissionTimes');

            if (json.instructions[x].admissionTimeScheme) {
              _node.setAttribute('admissionTimeScheme', JSON.stringify(json.instructions[x].admissionTimeScheme));
            }
            if (json.instructions[x].skipIfNoAdmissionForOrderDay !== undefined) {
              _node.setAttribute('skipIfNoAdmissionForOrderDay', json.instructions[x].skipIfNoAdmissionForOrderDay);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE,
              isGraphView ? WorkflowService.setStyleToSymbol('admissionTime', colorCode, self.theme) : 'admissionTime');

            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }

            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'admissionTime', 'admissionTime', v1);
              v2 = closingNode(json.instructions[x], v1.id, parent, 'AdmissionTime');
            } else {
              v2 = closingNode(v1, v1.id, parent, 'AdmissionTime');
            }
          } else if (json.instructions[x].TYPE === 'Cycle') {
            _node.setAttribute('displayLabel', 'cycle');
            if (json.instructions[x].schedule) {
              _node.setAttribute('schedule', JSON.stringify(json.instructions[x].schedule));
            }

            if (json.instructions[x].onlyOnePeriod !== undefined) {
              _node.setAttribute('onlyOnePeriod', json.instructions[x].onlyOnePeriod);
            }
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('cycle', colorCode, self.theme) : 'cycle');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'cycle', 'cycle', v1);
              v2 = joinForkListAndCycle(json.instructions[x], v1.id, parent, 'Cycle');
            } else {
              v2 = joinForkListAndCycle(v1, v1.id, parent, 'Cycle');
            }
          } else if (json.instructions[x].TYPE === 'Try') {
            _node.setAttribute('displayLabel', 'try');
            v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('try', colorCode, self.theme) : 'try');
            if (mapObj.vertixMap && json.instructions[x].position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].position), v1);
            }
            const node = doc.createElement('Catch');
            node.setAttribute('displayLabel', 'catch');
            node.setAttribute('targetId', v1.id);
            node.setAttribute('uuid', json.instructions[x].uuid);
            const cv1 = graph.insertVertex(v1, null, node, 0, 0, WorkflowService.CATCH_WIDTH, WorkflowService.CATCH_HEIGHT, (json.instructions[x].catch && json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) ?
              (isGraphView ? WorkflowService.setStyleToVertex('catch', colorCode, self.theme) : 'catch') : (isGraphView ? WorkflowService.setStyleToVertex('dashRectangle', colorCode, self.theme) : 'dashRectangle'));
            if (mapObj.vertixMap && json.instructions[x].catch && json.instructions[x].catch.position) {
              mapObj.vertixMap.set(JSON.stringify(json.instructions[x].catch.position), cv1);
            }
            let _id = v1;
            if (json.instructions[x].catch) {
              json.instructions[x].catch.id = cv1.id;
              if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                recursive(json.instructions[x].catch, 'endTry', v1, path, versionId);
                connectInstruction(cv1, vertexMap.get(json.instructions[x].catch.instructions[0].uuid), 'catch', 'catch', v1);
                _id = catchEnd(json.instructions[x].catch);
              } else {
                json.instructions[x].catch.instructions = [];
                _id = cv1;
              }
            }

            if (json.instructions[x].instructions && json.instructions[x].instructions.length > 0) {
              recursive(json.instructions[x], '', v1, path, versionId);
              connectInstruction(v1, vertexMap.get(json.instructions[x].instructions[0].uuid), 'try', 'try', v1);
              const _lastNode = json.instructions[x].instructions[json.instructions[x].instructions.length - 1];
              if (self.isInstructionCollapsible(_lastNode.TYPE)) {
                const end = graph.getModel().getCell(mapObj.nodeMap.get(_lastNode.id));
                connectInstruction(end, cv1, 'try', 'try', v1);
              } else {
                const end = graph.getModel().getCell(_lastNode.id);
                if (json.instructions[x].catch) {
                  connectInstruction(end, cv1, 'try', 'try', v1);
                } else {
                  _id = end;
                }
              }
            } else {
              if (json.instructions[x].catch) {
                connectInstruction(v1, cv1, 'try', 'try', v1);
              }
            }
            v2 = endTry(_id, v1.id, parent);
          }

          if (endNode) {
            connectInstruction(endNode, v1, type, type, parent);
            endNode = null;
          }

          if (json.instructions.length > (x + 1) && v2) {
            endNode = v2;
          }

          if (!vertexMap.has(json.instructions[x].uuid)) {
            vertexMap.set(json.instructions[x].uuid, v1);
          }
          if (v1) {
            json.instructions[x].id = v1.id;
            if (self.isInstructionCollapsible(json.instructions[x].TYPE)) {
              if (json.instructions[x].TYPE === 'Segment') {
                v1.collapsed = json.instructions[x].isCollapsed !== false;
              } else {
                v1.collapsed = json.instructions[x].isCollapsed == '1';
              }
            }
          }

          if (x > 0) {
            const prev = json.instructions[x - 1];
            if (prev.TYPE !== 'Fork' && prev.TYPE !== 'CaseWhen' && prev.TYPE !== 'ForkList' && prev.TYPE !== 'ConsumeNotices' && prev.TYPE !== 'If' && prev.TYPE !== 'When' && prev.TYPE !== 'Try' && prev.TYPE !== 'Retry' && prev.TYPE !== 'Lock' && prev.TYPE !== 'StickySubagent' && prev.TYPE !== 'Options' && prev.TYPE !== 'AdmissionTime' && prev.TYPE !== 'Cycle' && prev.TYPE !== 'ElseWhen' && prev.TYPE !== 'Segment' && vertexMap.get(prev.uuid)) {
              connectInstruction(vertexMap.get(prev.uuid), v1, type, type, parent);
            }
          }
        }
      }
    }

    function createCollapsedObjects(json: any, parent: any): void {
      const node1 = doc.createElement('Workflow');
      const workflowName = json.path.substring(json.path.lastIndexOf('/') + 1);
      node1.setAttribute('workflowName', workflowName);
      node1.setAttribute('path', json.path);
      const w1 = graph.insertVertex(parent, null, node1, 0, 0, 160, 40, WorkflowService.setStyleToVertex('', colorCode, self.theme, null));
      if (json.compressData && json.compressData.length > 0) {
        for (let i = 0; i < json.compressData.length; i++) {
          let b1;
          if (mapObj.boardMap.has(json.compressData[i].name)) {
            b1 = mapObj.boardMap.get(json.compressData[i].name);
          } else {
            const node = doc.createElement('Board');
            node.setAttribute('displayLabel', json.compressData[i].name);
            b1 = graph.insertVertex(parent, null, node, 0, 0, 130, 36, 'order;fillColor=#856088;strokeColor=#856088;');
            mapObj.boardMap.set(json.compressData[i].name, b1);
          }
          for (let x = 0; x < json.compressData[i].instructions.length; x++) {
            const _node = doc.createElement(json.compressData[i].instructions[x].TYPE);
            if (json.compressData[i].instructions[x].state) {
              _node.setAttribute('state', JSON.stringify(json.compressData[i].instructions[x].state));
            }
            let v1;
            const cell = vertexMap.get(json.compressData[i].instructions[x].uuid);
            if (json.compressData[i].instructions[x].TYPE === 'PostNotices') {
              _node.setAttribute('displayLabel', 'postNotices');
              if (json.compressData[i].instructions[x].noticeBoardNames !== undefined) {
                _node.setAttribute('noticeBoardNames', isArray(json.compressData[i].instructions[x].noticeBoardNames) ?
                  json.compressData[i].instructions[x].noticeBoardNames.join(',') : json.compressData[i].instructions[x].noticeBoardNames);
              }
              _node.setAttribute('uuid', json.compressData[i].instructions[x].uuid);
              if (cell && cell.getAttribute('uuid') == json.compressData[i].instructions[x].uuid) {
                v1 = cell;
              } else {
                v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('postNotices', colorCode, self.theme) : 'postNotices');
                if (mapObj.vertixMap && json.compressData[i].instructions[x].position) {
                  mapObj.vertixMap.set(JSON.stringify(json.compressData[i].instructions[x].position), v1);
                }
                if ((boardType === 'ExpectNotices' || boardType === 'ConsumeNotices') && json.compressData[i].instructions[x].noticeBoardNames && (objectName === json.compressData[i].instructions[x].noticeBoardNames.join(',') ||
                  (json.compressData[i].instructions[x].noticeBoardNames.filter((o1: any) => boardNames.some((o2: any) => o1 === o2))))) {
                  connectInstruction(v1, mapObj.cell, objectName, '', parent);
                }
              }
            } else if (json.compressData[i].instructions[x].TYPE === 'ExpectNotices') {
              _node.setAttribute('displayLabel', 'expectNotices');
              if (json.compressData[i].instructions[x].noticeBoardNames !== undefined) {
                _node.setAttribute('noticeBoardNames', json.compressData[i].instructions[x].noticeBoardNames);
              }
              _node.setAttribute('uuid', json.compressData[i].instructions[x].uuid);
              if (cell && cell.getAttribute('uuid') == json.compressData[i].instructions[x].uuid) {
                v1 = cell;
              } else {
                v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('expectNotices', colorCode, self.theme) : 'expectNotices');
                if (mapObj.vertixMap && json.compressData[i].instructions[x].position) {
                  mapObj.vertixMap.set(JSON.stringify(json.compressData[i].instructions[x].position), v1);
                }
                let arr = self.coreService.convertExpToArray(json.compressData[i].instructions[x].noticeBoardNames);
                if (boardType === 'PostNotices' && (objectName === json.compressData[i].instructions[x].noticeBoardNames || arr.filter(o1 => boardNames.some((o2: any) => o1 === o2)))) {
                  connectInstruction(mapObj.cell, v1, objectName, '', parent);
                }
              }
            } else if (json.compressData[i].instructions[x].TYPE === 'ConsumeNotices') {
              _node.setAttribute('displayLabel', 'consumeNotices');
              if (json.compressData[i].instructions[x].noticeBoardNames !== undefined) {
                _node.setAttribute('noticeBoardNames', json.compressData[i].instructions[x].noticeBoardNames);
              }
              _node.setAttribute('uuid', json.compressData[i].instructions[x].uuid);

              if (cell && cell.getAttribute('uuid') == json.compressData[i].instructions[x].uuid) {
                v1 = cell;
              } else {
                v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('consumeNotices', colorCode, self.theme) : 'consumeNotices');
                if (mapObj.vertixMap && json.compressData[i].instructions[x].position) {
                  mapObj.vertixMap.set(JSON.stringify(json.compressData[i].instructions[x].position), v1);
                }
                let arr = self.coreService.convertExpToArray(json.compressData[i].instructions[x].noticeBoardNames);
                if (boardType === 'PostNotices' && (objectName === json.compressData[i].instructions[x].noticeBoardNames || arr.filter(o1 => boardNames.some((o2: any) => o1 === o2)))) {
                  connectInstruction(mapObj.cell, v1, objectName, '', parent);
                }
              }
            }

            if (!vertexMap.has(json.compressData[i].instructions[x].uuid)) {
              vertexMap.set(json.compressData[i].instructions[x].uuid, v1);
            }
            if (v1) {
              json.compressData[i].instructions[x].id = v1.id;
              if (graph.getEdgesBetween(w1, v1).length === 0) {
                connectInstruction(w1, v1, '', '', parent);
              }
              if (graph.getEdgesBetween(v1, b1).length === 0) {
                connectInstruction(v1, b1, '', '', parent);
              }
            }
          }
        }
      }

      if (mapObj.addOrderdMap.has(workflowName)) {
        let arr = mapObj.addOrderdMap.get(workflowName);
        arr = JSON.parse(arr);
        arr.forEach((id: number) => {
          connectInstruction(graph.getModel().getCell(id), w1, '', '', parent);
        });
      } else if (mapObj.cell && mapObj.cell.value.tagName !== 'ExpectNotices' && mapObj.cell.value.tagName !== 'ConsumeNotices' && mapObj.cell.value.tagName !== 'PostNotices') {
        connectInstruction(w1, mapObj.cell, '', '', parent);
      }
    }

    function connectInstruction(source: any, target: any, displayLabel: any, type: any, parent: any, result = null): void {
      // Create new Connection object
      const connNode = doc.createElement('Connection');
      let str = displayLabel;
      if (displayLabel && displayLabel.substring(0, 6) === '$TYPE$') {
        type = 'branch';
        str = displayLabel.substring(6);
      }
      if (result) {
        connNode.setAttribute('result', JSON.stringify(result));
      }
      connNode.setAttribute('displayLabel', str);
      connNode.setAttribute('type', type);
      graph.insertEdge(parent, null, connNode, source, target, (colorCode ? 'edgeStyle;strokeColor=' + colorCode : 'edgeStyle'));
    }

    function joinFork(branches: any, target: any, parent: any): any {
      const _node = doc.createElement('Join');
      _node.setAttribute('displayLabel', 'join');
      if (target.id) {
        _node.setAttribute('targetId', target.id);
      }
      const v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('join', colorCode, self.theme) : 'join');
      mapObj.nodeMap.set(target.id.toString(), v1.id.toString());
      if (isArray(branches)) {
        if (branches.length === 0) {
          connectInstruction(target, v1, '', '', parent);
        } else {
          for (let i = 0; i < branches.length; i++) {
            if (branches[i].instructions && branches[i].instructions.length > 0) {
              let x = branches[i].instructions[branches[i].instructions.length - 1];
              let pos;
              if ((x.TYPE === 'ImplicitEnd' || x.TYPE === 'CycleEnd' || x.TYPE === 'ForkListEnd' || x.TYPE === 'Join') && branches[i].instructions.length > 1) {
                pos = JSON.stringify(x.position);
                if (mapObj.vertixMap.has(pos)) {
                  mapObj.vertixMap.set(pos, v1);
                  const cell = vertexMap.get(x.uuid);
                  graph.removeCells([cell], true);
                  vertexMap.delete(x.uuid);
                }
                x = branches[i].instructions[branches[i].instructions.length - 2];
              }
              if (x) {
                let endNode;
                if (self.isInstructionCollapsible(x.TYPE)) {
                  endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
                } else {
                  endNode = vertexMap.get(x.uuid);
                }
                let arr = [];
                const prevVal = v1.value.getAttribute('positions');
                if (prevVal) {
                  arr = JSON.parse(prevVal);
                }
                arr.push(pos);
                v1.value.setAttribute('positions', JSON.stringify(arr));
                connectInstruction(endNode, v1, 'join', 'join', parent);
              }
            } else {
              connectInstruction(target, v1, '', '', parent);
            }
          }
        }
      } else {
        connectInstruction(branches, v1, '', '', parent);
      }
      return v1;
    }


    function endIf(branches: any, target: any, parent: any): any {
      const _node = doc.createElement('EndIf');
      _node.setAttribute('displayLabel', 'ifEnd');
      if (target.id) {
        _node.setAttribute('targetId', target.id);
      }
      const v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('if', colorCode, self.theme) : 'if');
      mapObj.nodeMap.set(target.id.toString(), v1.id.toString());
      let flag = true;
      if (branches.then && branches.then.instructions) {
        const x = branches.then.instructions[branches.then.instructions.length - 1];
        if (x) {
          let endNode;
          if (self.isInstructionCollapsible(x.TYPE)) {
            endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
          } else {
            endNode = vertexMap.get(x.uuid);
          }
          flag = false;
          connectInstruction(endNode, v1, 'endIf', 'endIf', parent);
        }
      }
      if (branches.else && branches.else.instructions) {
        const x = branches.else.instructions[branches.else.instructions.length - 1];
        if (x) {
          let endNode;
          if (self.isInstructionCollapsible(x.TYPE)) {
            endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
          } else {
            endNode = vertexMap.get(x.uuid);
          }
          flag = false;
          connectInstruction(endNode, v1, 'endIf', 'endIf', parent);
        }
      }
      if (flag) {
        connectInstruction(target, v1, '', '', parent);
      }
      return v1;
    }

    function endWhen(x: any, target: any, parent: any): any {
      const _node = doc.createElement('EndWhen');
      _node.setAttribute('displayLabel', 'whenEnd');
      if (target) {
        _node.setAttribute('targetId', target);
      }
      const v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('when', colorCode, self.theme) : 'when');
      mapObj.nodeMap.set(target.toString(), v1.id.toString());

      connectInstruction(x, v1, 'endWhen', 'endWhen', parent);
      return v1;
    }

    function endElse(branches: any, target: any, parent: any): any {
      const _node = doc.createElement('EndElse');
      _node.setAttribute('displayLabel', 'elseEnd');
      if (target.id) {
        _node.setAttribute('targetId', target.id);
      }
      const v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('elseWhen', colorCode, self.theme) : 'elseWhen');
      mapObj.nodeMap.set(target.id.toString(), v1.id.toString());
      let flag = true;
      if (branches.then && branches.then.instructions) {
        const x = branches.then.instructions[branches.then.instructions.length - 1];
        if (x) {
          let endNode;
          if (self.isInstructionCollapsible(x.TYPE)) {
            endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
          } else {
            endNode = vertexMap.get(x.uuid);
          }
          flag = false;
          connectInstruction(endNode, v1, 'endElse', 'endElse', parent);
        }
      }
      if (flag) {
        connectInstruction(target, v1, '', '', parent);
      }
      return v1;
    }

    function closingNode(branches: any, targetId: any, parent: any, type: any): any {
      const _node = doc.createElement(type === 'When' ? 'EndWhen' : type === 'ElseWhen' ? 'EndElse' : type === 'CaseWhen' ? 'EndCase' : type === 'Lock' ? 'EndLock' : type === 'StickySubagent' ? 'EndStickySubagent' : type === 'Options' ? 'EndOptions' : type === 'Segment' ? 'EndSegment' : type === 'AdmissionTime' ? 'EndAdmissionTime' : type === 'Retry' ? 'EndRetry' : type === 'ConsumeNotices' ? 'EndConsumeNotices' : 'EndCycle');
      _node.setAttribute('displayLabel', type === 'When' ? 'whenEnd' : type === 'ElseWhen' ? 'elseEnd' : type === 'CaseWhen' ? 'caseEnd' : type === 'Lock' ? 'lockEnd' : type === 'StickySubagent' ? 'stickySubagentEnd' : type === 'Options' ? 'optionsEnd' : type === 'Segment' ? 'segmentEnd' : type === 'AdmissionTime' ? 'admissionTimeEnd' : type === 'Retry' ? 'retryEnd' : type === 'ConsumeNotices' ? 'consumeNoticesEnd' : 'cycleEnd');
      if (targetId) {
        _node.setAttribute('targetId', targetId);
      }
      let v1;
      if (type === 'Lock') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('closeLock', colorCode, self.theme) : 'closeLock');
      } else if (type === 'StickySubagent') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('closeStickySubagent', colorCode, self.theme) : 'closeStickySubagent');
      } else if (type === 'Options') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('closeOptions', colorCode, self.theme) : 'closeOptions');
      } else if (type === 'Segment') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, 2, 2, isGraphView ? WorkflowService.setStyleToSymbol('closeSegment', colorCode, self.theme) : 'closeSegment');
      } else if (type === 'AdmissionTime') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('closeAdmissionTime', colorCode, self.theme) : 'closeAdmissionTime');
      } else if (type === 'Retry') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('retry', colorCode, self.theme) : 'retry');
      } else if (type === 'ConsumeNotices') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('closeConsumeNotices', colorCode, self.theme) : 'closeConsumeNotices');
      } else if (type === 'CaseWhen') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('caseWhen', colorCode, self.theme) : 'caseWhen');
      } else if (type === 'When') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('when', colorCode, self.theme) : 'when');
      } else if (type === 'ElseWhen') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('elseWhen', colorCode, self.theme) : 'elseWhen');
      }
      mapObj.nodeMap.set(targetId.toString(), v1.id.toString());

      if (branches.instructions && branches.instructions.length > 0) {
        const x = branches.instructions[branches.instructions.length - 1];
        if (x) {
          let endNode;
          if (self.isInstructionCollapsible(x.TYPE)) {
            endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
          } else {
            endNode = vertexMap.get(x.uuid);
          }
          const _label = type === 'When' ? 'endWhen' : type === 'ElseWhen' ? 'endElse' : type === 'CaseWhen' ? 'endCase' : type === 'Lock' ? 'endLock' : type === 'StickySubagent' ? 'endStickySubagent' : type === 'Options' ? 'endOptions' : type === 'Segment' ? 'endSegment' : type === 'AdmissionTime' ? 'endAdmissionTime' : type === 'Retry' ? 'endRetry' : type === 'ConsumeNotices' ? 'endConsumeNotices' : 'endCycle';
          connectInstruction(endNode, v1, _label, _label, parent);
        }
      } else {
        connectInstruction(branches, v1, '', '', parent);
      }
      return v1;
    }

    function joinForkListAndCycle(branches: any, targetId: any, parent: any, type: any): any {
      const _node = doc.createElement('End' + type);
      _node.setAttribute('displayLabel', type === 'Cycle' ? 'cycleEnd' : 'forkListEnd');
      if (targetId) {
        _node.setAttribute('targetId', targetId);
      }

      let v1;
      if (type === 'Cycle') {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('cycle', colorCode, self.theme) : 'cycle');
      } else {
        v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToSymbol('close' + type, colorCode, self.theme) : 'close' + type);
      }
      mapObj.nodeMap.set(targetId.toString(), v1.id.toString());

      if (branches.instructions && branches.instructions.length > 0) {
        let x = branches.instructions[branches.instructions.length - 1];
        let pos;
        if ((x.TYPE === 'ImplicitEnd' || x.TYPE === 'CycleEnd' || x.TYPE === 'ForkListEnd' || x.TYPE === 'Join' || x.TYPE === 'endCase') && branches.instructions.length > 1) {
          pos = JSON.stringify(x.position);
          if (mapObj.vertixMap.has(pos)) {
            mapObj.vertixMap.set(pos, v1);
            const cell = vertexMap.get(x.uuid);
            graph.removeCells([cell], true);
            vertexMap.delete(x.uuid);
          }
          x = branches.instructions[branches.instructions.length - 2];
        }
        if (x) {
          let endNode;
          if (self.isInstructionCollapsible(x.TYPE)) {
            endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
          } else {
            endNode = vertexMap.get(x.uuid);
          }
          const arr = [pos];
          const prevVal = v1.value.getAttribute('positions')
          if (prevVal) {
            arr.push(prevVal)
          }
          v1.value.setAttribute('positions', JSON.stringify(arr));
          connectInstruction(endNode, v1, 'end' + type, 'end' + type, parent);
        }
      } else {
        connectInstruction(branches, v1, '', '', parent);
      }
      return v1;
    }

    function endTry(x: any, targetId: any, parent: any): any {
      const _node = doc.createElement('EndTry');
      _node.setAttribute('displayLabel', 'tryEnd');
      if (targetId) {
        _node.setAttribute('targetId', targetId);
      }
      const v1 = graph.insertVertex(parent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, isGraphView ? WorkflowService.setStyleToVertex('try', colorCode, self.theme) : 'try');
      mapObj.nodeMap.set(targetId.toString(), v1.id.toString());

      connectInstruction(x, v1, 'endTry', 'endTry', parent);
      return v1;
    }

    function catchEnd(branches: any) {
      let x = branches.instructions[branches.instructions.length - 1];
      if (!x) {
        x = branches;
      }
      if (x) {
        let endNode;
        if (self.isInstructionCollapsible(x.TYPE)) {
          endNode = graph.getModel().getCell(mapObj.nodeMap.get(x.id));
        } else {
          endNode = vertexMap.get(x.uuid);
        }
        return endNode;
      }
    }

    if (!mainJson.isExpanded && isGraphView && mainJson.compressData) {
      createCollapsedObjects(mainJson, defaultParent);
    } else {
      recursive(mainJson, '', defaultParent, mainJson.path, mainJson.versionId);
      connectWithDummyNodes(mainJson);
    }
  }

  public changeCellStyle(graph, cell, isBlur, isColor = false): void {
    const state = graph.view.getState(cell);
    if (state && state.shape) {
      state.style[mxConstants.STYLE_OPACITY] = isBlur ? 60 : 100;
      if (isColor) {
        state.style[mxConstants.STYLE_FILLCOLOR] = '#b1d7f8';
        state.style[mxConstants.STYLE_STROKECOLOR] = '#739fc4';
      }
      state.shape.apply(state);
      state.shape.redraw();
    }
  }

  public convertValueToString(cell: any, graph: any, jobs = []): string {
    function getClass(input: string, num: number): string {
      if (input.length > num) {
        return 'p-l-md ';
      } else {
        return '';
      }
    }

    function truncate(input: string, num: number): string {
      if (input.length > num) {
        return input.substring(0, num) + '...';
      } else {
        return input;
      }
    }

    let str = '';
    if (mxUtils.isNode(cell.value)) {
      if (cell.value.tagName === 'Process') {
        const title = cell.getAttribute('title');
        if (title != null && title.length > 0) {
          this.translate.get('workflow.label.' + title).subscribe(translatedValue => {
            str = translatedValue;
          });
          return str;
        }
        return '';
      } else if (cell.value.tagName === 'Job') {

        const lb = cell.getAttribute('label');
        if (lb) {
          const edge = graph.getOutgoingEdges(cell)[0];
          if (edge) {
            edge.setAttribute('label', lb);
          }
        }
        const docName = cell.getAttribute('documentationName');
        let className = 'hide';
        if (docName) {
          className = 'show-block';
        }
        let state = cell.getAttribute('state');
        let jobTemplate = '';
        if (jobs.length > 0) {
          for (let i in jobs) {
            if (cell.getAttribute('jobName') == jobs[i].name) {
              if (jobs[i].value.jobTemplate) {
                this.changeCellStyle(graph, cell, false, true);
                jobTemplate = '<div class="job-temp-text"><span class = "text-xs"><i class="icon-jobs-icon icon-color tree-icon p-r-xs"></i>' + jobs[i].value.jobTemplate.name + '</span></div>';
              }
              break;
            }
          }
        }
        let str = '<div class="cursor workflow-title ' + getClass(cell.getAttribute('jobName'), WorkflowService.JOB_NAME_PAD_CHARS) + '"><i id="doc-type" class="cursor fa fa-book p-r-xs ' + className + '"></i>'
          + cell.getAttribute('jobName') + '</div>';
        if (state) {
          state = JSON.parse(state);
          if (state._text) {
            const class1 = this.coreService.getColor(state.severity, 'text');
            let skip = '';
            this.translate.get(state._text).subscribe(translatedValue => {
              skip = translatedValue;
            });
            str += '<div><span class = "text-xs ' + class1 + '">' + skip + '</span></div>';
          }
        }
        if (jobTemplate) {
          str += jobTemplate;
        }

        return str;
      } else if (cell.value?.tagName === 'Workflow') {
        const cls = cell.getAttribute('type') === 'expect' ? 'm-t-n-6' : cell.getAttribute('type') === 'post' ? 'm-t-sm' : '';
        return '<div class="cursor text-dark ' + cls + '"><i class="icon-workflows-icon p-r-xs"></i>'
          + truncate(cell.getAttribute('workflowName'), cls ? 16 : 20) + '</div>';
      } else if (cell.value?.tagName === 'Board') {
        return '<div class="cursor text-dark"><i class="fa fa-thumb-tack p-r-xs"></i>'
          + truncate(cell.getAttribute('displayLabel'), 18) + '</div>';
      } else if (cell.value?.tagName === 'Order') {
        let data = cell.getAttribute('order');
        data = JSON.parse(data);
        let className = 'hide';
        if (data.cyclicOrder) {
          className = 'show';
        }
        const class1 = data.state ? this.coreService.getColor(data.state.severity, data.marked ? 'bg' : 'text') : '';
        const class2 = data.marked ? this.coreService.getColor(data.marked.severity, 'bg') : '';
        str = '<div class="vertex-text"><div class="block-ellipsis-job">' +
          '<i style="position: absolute;margin-top: -2px;margin-left: -10px;" class="fa fa-repeat ' + className + '" aria-hidden="true"></i>';
        if (data.marked) {
          str = str + '<span class="half-circle half-circle-left ' + class1 + '"></span>' +
            '<span class="half-circle half-circle-right m-r-xs ' + class2 + '"></span>';
        } else {
          str = str + '<i class="fa fa-circle text-xs p-r-xs ' + class1 + '"></i>';
        }
        if (data.state && (data.state._text !== 'SCHEDULED' && data.state._text !== 'PENDING')) {
          str = str + '<a id="order-type" class="text-hover-primary">' + data.orderId + '</a></div>';
        } else {
          str = str + data.orderId + '</div>';
        }
        if (data.question) {
          str = str + '<div>Prompt: ' + data.question + '</div>';
        }
        if (data.scheduledFor) {
          if (!data.scheduledNever) {
            str = str + ' <span class="text-xs" >' + this.stringDatePipe.transform(data.scheduledFor) + '</span>';
          } else {
            let never = '';
            this.translate.get('common.label.never').subscribe(translatedValue => {
              never = translatedValue;
            });
            str = str + ' <span class="text-xs" >' + never + '</span>';
          }
        }
        str = str + '</div>';
        return str;
      } else if (cell.value?.tagName === 'Count') {
        const count = cell.getAttribute('count');
        return '<i class="text-white text-xs cursor">' + count + '</i>';
      } else {
        let x = cell.getAttribute('displayLabel');
        if (cell.value?.tagName === 'SegmentContainer') {
          return cell.getAttribute('label') || '';
        }
        if (cell.value?.tagName === 'Segment') {
          const userLabel = cell.getAttribute('label');
          if (userLabel && userLabel.trim().length > 0) {
            return userLabel;
          }
          this.translate.get('workflow.label.' + x).subscribe(translatedValue => {
            str = translatedValue;
          });
          return str;
        }
        if (cell.value?.tagName === 'Connection') {
          if (x === 'then' || x === 'else') {
            this.translate.get('workflow.label.' + x).subscribe(translatedValue => {
              str = translatedValue.toLowerCase();
            });
          } else if ((cell.source?.value?.tagName === 'Job' && cell.source?.getAttribute('label'))) {
            str = cell.source.getAttribute('label');
          } else if (cell.source?.value?.tagName === 'Fork') {
            str = x;
          } else if (cell.source?.value?.tagName === 'CaseWhen') {
            str = x;
          }
          if (((cell.source?.value?.tagName === 'AddOrder'))) {
            str = cell.source.getAttribute('workflowName');
          }
        } else if (x) {
          this.translate.get('workflow.label.' + x).subscribe(translatedValue => {
            str = translatedValue;
          });
          // A name wider than its diamond ("Case-When" on the small shapes) is
          // drawn smaller, and shortened with "..." if even that does not fit
          // (the full name is then shown in the tooltip).
          str = WorkflowService.shapeName(cell, str).html;
          let _state = cell.getAttribute('state');
          if (_state) {
            try {
              _state = JSON.parse(_state);
              if (_state && _state._text) {
                this.translate.get(_state._text).subscribe(translatedValue => {
                  str = str + ' <br><span class="label bg-red">' + translatedValue + '</span>';
                });
              }
            } catch (e) {
            }
          }
        }
        return str;
      }
    }
    return str;
  }

  public getTooltipForCell(cell: any): string {
    const tip = this.getInstructionTooltip(cell);
    // Name shortened on a diamond it does not fit (see shapeName): show it in full here.
    const x = cell && mxUtils.isNode(cell.value) ? cell.getAttribute('displayLabel') : null;
    if (x && (WorkflowService.DIAMOND_TAGS.includes(cell.value.tagName) || WorkflowService.SYMBOL_TAGS.includes(cell.value.tagName))) {
      let name = '';
      this.translate.get('workflow.label.' + x).subscribe(translatedValue => {
        name = translatedValue;
      });
      if (name && WorkflowService.shapeName(cell, name).shortened && tip !== name) {
        return '<b>' + name + '</b>' + (tip ? '</br>' + tip : '');
      }
    }
    return tip;
  }

  /**
   * Instructions drawn as a diamond with their name inside (setStyleToVertex
   * 'rhombus', and Retry), including their ends.
   */
  static readonly DIAMOND_TAGS = ['If', 'EndIf', 'Try', 'EndTry', 'Retry', 'EndRetry', 'Cycle', 'EndCycle',
    'CaseWhen', 'EndCase', 'When', 'EndWhen', 'ElseWhen', 'EndElse'];

  /**
   * Instructions drawn as a symbol. Where their name is drawn below the symbol
   * (the graphical view's 'symbol' style), it gets SYMBOL_NAME_ROOM: the room
   * before it reaches the next step or branch beside it.
   */
  static readonly SYMBOL_TAGS = ['Fork', 'Join', 'ForkList', 'EndForkList', 'Lock', 'EndLock', 'StickySubagent', 'EndStickySubagent',
    'Options', 'EndOptions', 'AdmissionTime', 'EndAdmissionTime', 'ConsumeNotices', 'EndConsumeNotices', 'ExpectNotices',
    'PostNotices', 'Sleep', 'Prompt', 'Finish', 'Fail', 'Break', 'AddOrder'];
  static readonly SYMBOL_NAME_ROOM = 74;

  /** Font size of a name that does not fit its diamond at the normal 12px. */
  static readonly SMALL_NAME_SIZE = 9;

  /**
   * How an instruction's name is drawn inside its diamond (or below its symbol): at the normal 12px
   * when it fits; else at SMALL_NAME_SIZE; else at that size shortened with
   * "..." (shortened = true: the full name then goes into the tooltip).
   * Measured with mxGraph's text measurement against the diamond's width less
   * its narrow corners, so it works for every language. Other instructions are
   * returned unchanged.
   */
  static shapeName(cell: any, name: string): { html: string; shortened: boolean } {
    if (!name || !cell || !cell.value) {
      return {html: name, shortened: false};
    }
    const tag = cell.value.tagName;
    let room: number;
    if (WorkflowService.DIAMOND_TAGS.includes(tag)) {
      const geo = cell.geometry;
      room = (geo && geo.width ? geo.width : WorkflowService.DIAMOND_SIZE) - 6;
    } else if (WorkflowService.SYMBOL_TAGS.includes(tag) && String(cell.style || '').indexOf('symbol') === 0) {
      // Name drawn below the symbol (graphical view). In the editor symbols do
      // not draw their name, so it is left untouched there.
      room = WorkflowService.SYMBOL_NAME_ROOM;
    } else {
      return {html: name, shortened: false};
    }
    const width = (text: string, size: number): number => {
      let w = 0;
      try {
        const r = mxUtils.getSizeForString(text, size, mxConstants.DEFAULT_FONTFAMILY);
        w = r ? r.width : 0;
      } catch (e) {
        w = 0;
      }
      return w > 0 ? w : text.length * size * 0.52;   // no measurement available: estimate
    };
    if (width(name, 12) <= room) {
      return {html: name, shortened: false};
    }
    const small = WorkflowService.SMALL_NAME_SIZE;
    const span = (text: string) => '<span style="font-size:' + small + 'px">' + mxUtils.htmlEntities(text) + '</span>';
    if (width(name, small) <= room) {
      return {html: span(name), shortened: false};
    }
    let cut = name.length - 1;
    while (cut > 1 && width(name.substring(0, cut) + '\u2026', small) > room) {
      cut--;
    }
    return {html: span(name.substring(0, cut) + '\u2026'), shortened: true};
  }

  private getInstructionTooltip(cell: any): string {
    let str = '';
    if (mxUtils.isNode(cell.value)) {
      if (cell.value.tagName === 'Process' || cell.value.tagName === 'Connection') {
        return '';
      } else if (cell.value.tagName === 'Job') {
        let name = '', label = '';
        this.translate.get('workflow.label.name').subscribe(translatedValue => {
          name = translatedValue;
        });
        this.translate.get('workflow.label.label').subscribe(translatedValue => {
          label = translatedValue;
        });
        return '<b>' + name + '</b> : ' + (cell.getAttribute('jobName') || '-') + '</br>' +
          '<b>' + label + '</b> : ' + (cell.getAttribute('label') || '-');
      } else if (cell.value.tagName === 'Workflow') {
        let name = '';
        this.translate.get('workflow.label.name').subscribe(translatedValue => {
          name = translatedValue;
        });
        return '<b>' + name + '</b> : ' + (cell.getAttribute('workflowName') || '-');
      } else if (cell.value.tagName === 'Board') {
        let name = '';
        this.translate.get('workflow.label.name').subscribe(translatedValue => {
          name = translatedValue;
        });
        return '<b>' + name + '</b> : ' + (cell.getAttribute('displayLabel') || '-');
      } else if (cell.value.tagName === 'Retry') {
        let maxTries = '', delay = '';
        this.translate.get('workflow.label.maxTries').subscribe(translatedValue => {
          maxTries = translatedValue;
        });
        this.translate.get('workflow.label.delay').subscribe(translatedValue => {
          delay = translatedValue;
        });
        return '<b>' + maxTries + '</b> : ' + (cell.getAttribute('maxTries') || '-') + '</br>' +
          '<b>' + delay + '</b> : ' + (cell.getAttribute('retryDelays') || '-');
      } else if (cell.value.tagName === 'If') {
        let msg = '';
        this.translate.get('workflow.label.predicate').subscribe(translatedValue => {
          msg = translatedValue;
        });
        return '<b>' + msg + '</b> : ' + (cell.getAttribute('predicate') || '-');
      } else if (cell.value.tagName === 'When') {
        let msg = '';
        this.translate.get('workflow.label.predicate').subscribe(translatedValue => {
          msg = translatedValue;
        });
        return '<b>' + msg + '</b> : ' + (cell.getAttribute('predicate') || '-');
      } else if (cell.value.tagName === 'ForkList') {
        const agentName = cell.getAttribute('agentName');
        let msg = '';
        if (agentName) {
          this.translate.get('workflow.label.agentCluster').subscribe(translatedValue => {
            msg = translatedValue;
          });
          return '<b>' + msg + '</b> : ' + agentName;
        } else {
          this.translate.get('workflow.label.children').subscribe(translatedValue => {
            msg = translatedValue;
          });
          return '<b>' + msg + '</b> : ' + (cell.getAttribute('children') || '-');
        }
      } else if (cell.value.tagName === 'StickySubagent') {
        const agentName = cell.getAttribute('agentName');
        let msg = '';
        this.translate.get('workflow.label.agentCluster').subscribe(translatedValue => {
          msg = translatedValue;
        });
        return '<b>' + msg + '</b> : ' + agentName;
      } else if (cell.value.tagName === 'Lock') {
        let demands = cell.getAttribute('demands');
        if (demands && typeof demands == 'string') {
          demands = JSON.parse(demands);
          if (isArray(demands)) {
            demands.forEach((lock, index) => {
              str = str + lock.lockName + (index == demands.length - 1 ? '' : ', ')
            })
          }
        }
        return str;
      } else if (cell.value.tagName === 'Fail') {
        let msg = '';
        let returnCode = '';
        this.translate.get('workflow.label.message').subscribe(translatedValue => {
          msg = translatedValue;
        });
        this.translate.get('workflow.label.returnCode').subscribe(translatedValue => {
          returnCode = translatedValue;
        });
        const outcome = cell.getAttribute('outcome') ? JSON.parse(cell.getAttribute('outcome')) : {};
        return '<b>' + msg + '</b> : ' + (cell.getAttribute('message') || '-') + '</br>' +
          '<b>' + returnCode + '</b> : ' + (outcome.returnCode || '-');
      } else if (cell.value.tagName === 'AddOrder') {
        let workflowName = '';
        this.translate.get('workflow.label.workflowName').subscribe(translatedValue => {
          workflowName = translatedValue;
        });
        return '<b>' + workflowName + '</b> : ' + (cell.getAttribute('workflowName') || '-');
      } else if (cell.value.tagName === 'Prompt') {
        let question = '';
        this.translate.get('workflow.label.question').subscribe(translatedValue => {
          question = translatedValue;
        });
        return '<b>' + question + '</b> : ' + (cell.getAttribute('question') || '-');
      } else if (cell.value.tagName === 'Order') {
        let data = cell.getAttribute('order');
        data = JSON.parse(data);
        let state = '';
        let orderId;
        let _reason = '';
        let _text = '';
        let _markedText = '';
        let priority;
        let scheduledFor = '', cyclicOrder = '', begin = '', end = '', orders = '';
        let cycleState = '', since = '', next = '', index = '';
        this.translate.get('workflow.label.orderId').subscribe(translatedValue => {
          orderId = translatedValue;
        });
        if (data.state._reason) {
          this.translate.get('common.label.comment').subscribe(translatedValue => {
            _reason = translatedValue;
          });
        }
        this.translate.get('order.label.state').subscribe(translatedValue => {
          state = translatedValue;
        });
        this.translate.get('order.label.priority').subscribe(translatedValue => {
          priority = translatedValue;
        });
        this.translate.get('order.label.scheduledFor').subscribe(translatedValue => {
          scheduledFor = translatedValue;
        });
        this.translate.get(data.state._text).subscribe(translatedValue => {
          _text = translatedValue;
        });
        if (data.marked) {
          this.translate.get(data.marked._text).subscribe(translatedValue => {
            _markedText = translatedValue;
          });
        }
        if (data.cyclicOrder) {
          this.translate.get('dailyPlan.label.cyclicOrder').subscribe(translatedValue => {
            cyclicOrder = translatedValue;
          });
          this.translate.get('dailyPlan.label.begin').subscribe(translatedValue => {
            begin = translatedValue;
          });
          this.translate.get('dailyPlan.label.end').subscribe(translatedValue => {
            end = translatedValue;
          });
          this.translate.get('order.label.orders').subscribe(translatedValue => {
            orders = translatedValue;
          });
        }
        if (data.cycleState) {
          this.translate.get('order.cycleState.label.cycleState').subscribe(translatedValue => {
            cycleState = translatedValue;
          });
          this.translate.get('order.cycleState.label.since').subscribe(translatedValue => {
            since = translatedValue;
          });
          this.translate.get('order.cycleState.label.next').subscribe(translatedValue => {
            next = translatedValue;
          });
          this.translate.get('order.cycleState.label.index').subscribe(translatedValue => {
            index = translatedValue;
          });
        }
        const class1 = this.coreService.getColor(data.state.severity, 'text');
        const class2 = data.marked ? this.coreService.getColor(data.marked.severity, 'text') : '';
        let div = '<div><b>' + orderId + '</b> : ' + (data.orderId || '-') + '</br>' +
          '<b>' + state + '</b> : <span class="' + class1 + '">' + _text + '</span><span class="' + class2 + '">' + (_markedText ? '/' + _markedText : '') + '</span>' + '</br>';
        if (_reason) {
          div = div + '<b>' + _reason + '</b> : ' + (data.state._reason || '-') + '</br>';
        }
        if (data.obstacles && data.obstacles.length > 0) {
          for (let i = 0; i < data.obstacles.length; i++) {
            this.translate.get(data.obstacles[i].type).subscribe(translatedValue => {
              div = div + '<b>' + translatedValue + '</b> : ' + this.stringDatePipe.transform(data.obstacles[i].until) + '</br>';
            });
          }
        }
        if (data.cyclicOrder) {
          div = div + '<b class="m-b-xs">' + cyclicOrder + '</b></br>';
          div = div + '<b class="p-l-sm">' + begin + '</b> : ' + this.stringDatePipe.transform(data.cyclicOrder.firstStart) + '</br>';
          div = div + '<b class="p-l-sm">' + end + '</b> : ' + this.stringDatePipe.transform(data.cyclicOrder.lastStart) + '</br>';
          div = div + '<b class="p-l-sm">' + orders + '</b> : ' + data.cyclicOrder.count;
        }
        if (data.expectedNotices) {
          let noticeLabel = '';
          this.translate.get('order.label.expectedNotices').subscribe(translatedValue => {
            noticeLabel = translatedValue;
          });
          div = div + ' <b class="m-b-xs" >' + noticeLabel + ' :</b></br>';
          for (let x in data.expectedNotices) {
            div = div + ' <span class="p-l-sm" >' + data.expectedNotices[x].boardName + '</span></br>';
          }
        }
        if (data.cycleState) {
          div = div + '<b class="m-b-xs">' + cycleState + '</b></br>';
          if (data.cycleState.since) {
            div = div + '<b class="p-l-sm">' + since + '</b> : ' + this.stringDatePipe.transform(data.cycleState.since) + '</br>';
          }
          if (data.cycleState.next) {
            div = div + '<b class="p-l-sm">' + next + '</b> : ' + this.stringDatePipe.transform(data.cycleState.next) + '</br>';
          }
          div = div + '<b class="p-l-sm">' + index + '</b> : ' + data.cycleState.index;
        } else {
          if (data.scheduledFor) {
            if (!data.scheduledNever) {
              div = div + '<b>' + scheduledFor + '</b> : ' + this.stringDatePipe.transform(data.scheduledFor);
            } else {
              let never = '';
              this.translate.get('common.label.never').subscribe(translatedValue => {
                never = translatedValue;
              });
              if (never) {
                never = never.toLowerCase();
              }
              div = div + '<b>' + scheduledFor + '</b> : ' + never;
            }
          }
        }
        if (data.priority) {
          div = div + '<b>' + priority + '</b> : ' + data.priority + '</b></br>';
        }
        div = div + '</div>';
        return div;
      } else {
        const x = cell.getAttribute('displayLabel');
        if (x) {
          this.translate.get('workflow.label.' + x).subscribe(translatedValue => {
            str = translatedValue;
          });
        }
        if (((cell.value.tagName === 'PostNotices' || cell.value.tagName === 'ConsumeNotices' || cell.value.tagName === 'ExpectNotices'))) {
          let boards = cell.getAttribute('noticeBoardNames');
          if (boards && typeof boards == 'string') {
            str = str + ': ' + boards;
          }
        }
        return str;
      }
    }
    return str;
  }

  convertDurationToString(time: any): string {
    if (time) {
      const seconds = Number(time);
      const y = Math.floor(seconds / (3600 * 365 * 24));
      const m = Math.floor((seconds % (3600 * 365 * 24)) / (3600 * 30 * 24));
      const w = Math.floor(((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) / (3600 * 7 * 24));
      const d = Math.floor((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) / (3600 * 24));
      const h = Math.floor(((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) / 3600);
      const M = Math.floor((((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) / 60);
      const s = Math.floor(((((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) % 60));
      if (y == 0 && m == 0 && w == 0 && d == 0) {
        if (h == 0 && M == 0) {
          return s + 's';
        } else {
          return (h < 10 ? '0' + h : h) + ':' + (M < 10 ? '0' + M : M) + ':' + (s < 10 ? '0' + s : s);
        }
      } else {
        return (y != 0 ? y + 'y ' : '') + (m != 0 ? m + 'm ' : '') + (w != 0 ? w + 'w ' : '') + (d != 0 ? d + 'd ' : '') + (h != 0 ? h + 'h ' : '') + (M != 0 ? M + 'M ' : '') + (s != 0 ? s + 's ' : '');
      }
    } else {
      return time;
    }
  }

  convertSecondToTime(seconds: number): string {
    const h = Math.floor(((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) / 3600);
    const m = Math.floor((((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) / 60);
    const s = Math.floor(((((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) % 60));
    return (h > 9 ? h : '0' + h) + ':' + (m > 9 ? m : '0' + m) + (s > 0 ? (':' + (s > 9 ? s : '0' + s)) : ':00');
  }

  convertDurationToHour(seconds: any): string {
    if (seconds === '0s') {
      return seconds;
    }
    if (seconds === '1m') {
      return seconds;
    }

    if (typeof seconds == 'string' && isNaN(seconds)) {
      return seconds;
    }
    if (seconds == 0) {
      return '0';
    }
    const w = Math.floor(((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) / (3600 * 7 * 24));
    const d = Math.floor((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) / (3600 * 24));
    const h = Math.floor(((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) / 3600);
    const m = Math.floor((((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) / 60);
    const s = Math.floor(((((((seconds % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) % 60));
    return ((w != 0 ? w + 'w ' : '') + (d != 0 ? d + 'd ' : '') + (h != 0 ? h + 'h ' : '') + (m != 0 ? m + 'm ' : '') + (s != 0 ? s + 's' : '')).trim();
  }

  convertStringToDuration(str: string, isDuration = false): number {

    function durationSeconds(timeExpr: string) {
      const units: any = {h: 3600, m: 60, s: 1};
      const regex = /(\d+)([hms])/g;
      let seconds = 0;
      let match: any[] | null;
      while ((match = regex.exec(timeExpr))) {
        seconds += parseInt(match[1], 10) * units[match[2]];
      }
      return seconds;
    }

    if (/^(\d+\s*[ywdhms]\s*)+$/i.test(str)) {
      const regex = /(\d+)\s*([ywdhms])/gi;
      let seconds = 0;
      let match: RegExpExecArray | null;

      while ((match = regex.exec(str))) {
        const val = parseInt(match[1], 10);
        const unit = match[2].toLowerCase();
        if (unit === 'y') {
          seconds += val * 365 * 24 * 3600;
        } else if (unit === 'w') {
          seconds += val * 7 * 24 * 3600;
        } else if (unit === 'd') {
          seconds += val * 24 * 3600;
        } else if (unit === 'h') {
          seconds += val * 3600;
        } else if (unit === 'm') {
          seconds += val * 60;
        } else if (unit === 's') {
          seconds += val;
        }
      }
      return seconds;
    }


    if (isDuration && (/^\s*(?:(?:\d+)h\s*)?(?:\d+m\s*)?(?:\d+s)?\s*$/.test(str))) {
      return durationSeconds(str);
    }

    if (/^([01][0-9]|2[0-3]):?([0-5][0-9]):?([0-5][0-9])\s*-\s*([01][0-9]|2[0-3]):?([0-5][0-9]):?([0-5][0-9])\s*$/.test(str)) {
      const interval = str.split('-');
      const a = interval[0].split(':');
      const b = interval[1].split(':');
      const s1 = (+a[0]) * 60 * 60 + (+a[1]) * 60 + (+a[2]);
      const s2 = (+b[0]) * 60 * 60 + (+b[1]) * 60 + (+b[2]);
      return s2 > s1 ? (s2 - s1) : (86400 - (s1 - s2));
    }

    if (/^((\d+)y[ ]?)?((\d+)m[ ]?)?((\d+)w[ ]?)?((\d+)d[ ]?)?((\d+)h[ ]?)?((\d+)M[ ]?)?((\d+)s[ ]?)?\s*$/.test(str)) {
      let seconds = 0;
      const a = str.split(' ');
      for (let i = 0; i < a.length; i++) {
        const frmt: string = a[i].charAt(a[i].length - 1);
        const val: number = Number(a[i].slice(0, a[i].length - 1));
        if (frmt && val) {
          if (frmt === 'y') {
            seconds += val * 365 * 24 * 3600;
          } else if (!isDuration && frmt === 'm') {
            seconds += val * 30 * 24 * 3600;
          } else if (frmt === 'w') {
            seconds += val * 7 * 24 * 3600;
          } else if (frmt === 'd') {
            seconds += val * 24 * 3600;
          } else if (frmt === 'h') {
            seconds += val * 3600;
          } else if (frmt === 'M' || (isDuration || frmt === 'm')) {
            seconds += val * 60;
          } else if (frmt === 's') {
            seconds += Number(val);
          }
        }
      }
      return seconds;
    } else if (/^([01][0-9]|2[0-3]):?([0-5][0-9]):?([0-5][0-9])\s*$/i.test(str)) {
      const a = str.split(':');
      if (a?.length == 1) {
        return parseInt(a[0], 10);
      } else if (a?.length == 2) {
        return (+a[0]) * 60 * 60 + (+a[1]) * 60;
      }
      return (+a[0]) * 60 * 60 + (+a[1]) * 60 + (+a[2]);
    } else {
      return parseInt(str, 10);
    }
  }

  isInstructionCollapsible(tagName: string): boolean {
    return (tagName === 'Fork' || tagName === 'CaseWhen' || tagName === 'ForkList' || tagName === 'If' || tagName === 'When' || tagName === 'Retry' || tagName === 'Options' || tagName === 'AdmissionTime'
      || tagName === 'Lock' || tagName === 'StickySubagent' || tagName === 'Cycle' || tagName === 'ElseWhen' || tagName === 'Try' || tagName === 'ConsumeNotices' || tagName === 'Segment');
  }

  isOnlyInstruction(tagName: string): boolean {
    return (tagName === 'ForkList' || tagName === 'Retry' || tagName === 'Options' || tagName === 'AdmissionTime'
      || tagName === 'Lock' || tagName === 'StickySubagent' || tagName === 'Cycle' || tagName === 'ElseWhen' || tagName === 'When' || tagName === 'ConsumeNotices' || tagName === 'Segment');
  }

  getLabelName(tagName: string): string {
    return tagName === 'Fork' ? 'join' : tagName === 'Retry' ? 'endRetry' : tagName === 'ConsumeNotices' ? 'endConsumeNotices'
      : tagName === 'Lock' ? 'endLock' : tagName === 'StickySubagent' ? 'endStickySubagent' : tagName === 'ForkList' ? 'endForkList'
        : tagName === 'Catch' ? 'catch' : tagName === 'If' ? 'endIf' : tagName === 'Cycle' ? 'endCycle' : tagName === 'Options' ? 'endOptions' : tagName === 'AdmissionTime' ? 'endAdmissionTime' : tagName === 'Try' ? 'endTry' : tagName === 'CaseWhen' ? 'endCase' : tagName === 'When' ? 'endWhen' : tagName === 'Segment' ? 'endSegment' : 'endElse';
  }

  isSingleInstruction(tagName: string): boolean {
    return (tagName === 'Job' || tagName === 'AddOrder' || tagName === 'Finish' || tagName === 'Fail' || tagName === 'Break' || tagName === 'Sleep' ||
      tagName === 'ExpectNotices' || tagName === 'PostNotices' || tagName === 'Prompt')
  }

  checkClosingCell(tagName: string): boolean {
    return tagName === 'Join' || tagName === 'EndCase' || tagName === 'EndIf' || tagName === 'EndWhen' || tagName === 'EndForkList' || tagName === 'EndTry' || tagName === 'EndStickySubagent'
      || tagName === 'EndRetry' || tagName === 'EndCycle' || tagName === 'EndElse' || tagName === 'EndLock' || tagName === 'EndConsumeNotices' || tagName === 'EndOptions' || tagName === 'EndAdmissionTime' || tagName === 'EndSegment';
  }

  exportInPng(name: string, isModal = false): void {
    const dom = isModal ? $('.graph2 #graph') : $('#graph');
    let ht = $(document).height();
    let wt = $(document).width();
    if (wt < dom.first()[0].scrollWidth) {
      wt = dom.first()[0].scrollWidth;
    }
    if (ht < dom.first()[0].scrollHeight) {
      ht = dom.first()[0].scrollHeight;
    }
    let bg = dom.css('background-color');
    bg = bg.substring(0, bg.length - 4);
    saveSvgAsPng(dom.first()[0].firstChild, name + '.png', {
      backgroundColor: bg + '1)',
      height: ht + 200,
      width: wt + 200,
      left: -50,
      top: -80
    });
  }

  sortPeriodList(periods: any): any {
    let specificDates: any[] = [];
    let weekdayPeriods: any[] = [];
    let monthPeriods: any[] = [];
    let specificDaysPeriods: any[] = [];
    periods.forEach((period: any) => {
      if (period.TYPE === 'SpecificDatePeriod') {
        specificDates.push(period);
      } else if (period.TYPE === 'MonthlyDatePeriod' || period.TYPE === 'MonthlyLastDatePeriod') {
        monthPeriods.push(period);
      } else if (period.TYPE === 'MonthlyWeekdayPeriod' || period.TYPE === 'MonthlyLastWeekdayPeriod') {
        specificDaysPeriods.push(period);
      } else {
        weekdayPeriods.push(period);
      }
    });

    return sortBy(weekdayPeriods, (i: any) => {
      return i.secondOfWeek;
    }).concat(sortBy(specificDaysPeriods, (i: any) => {
      return i.secondOfWeeks;
    })).concat(sortBy(specificDates, (i: any) => {
      return i.secondsSinceLocalEpoch;
    })).concat(
      sortBy(monthPeriods, (i: any) => {
        return i.secondOfMonth;
      })
    );
  }

  convertSecondIntoWeek(data: any, periodList: any, days: any, frequency: any): void {
    const hour = 3600;
    this.sortPeriodList(data.periods).forEach((period: any) => {
      const p: any = {
        startTime: 0,
        duration: period.duration
      };
      let obj: any = {};
      if (period.TYPE === 'WeekdayPeriod' || period.TYPE === 'DailyPeriod') {
        const hours = (period.secondOfWeek || period.secondOfDay || 0) / hour;
        const day = Math.floor(hours / 24) + 1;
        if (frequency.days && frequency.days.indexOf(day.toString()) === -1) {
          frequency.days.push(day.toString());
        }
        const d = day - 1;
        obj = {
          day,
          secondOfWeek: (d * 24 * 3600),
          frequency: days[day],
          periods: []
        };
        if (period.TYPE === 'DailyPeriod') {
          obj.frequency = '';
        }
        p.startTime = (period.secondOfWeek || period.secondOfDay || 0) - obj.secondOfWeek;
        p.text = this.getText(p.startTime, p.duration);
        let flag = true;
        if (periodList.length > 0) {
          if (period.TYPE === 'DailyPeriod') {
            for (const i in periodList) {
              if (periodList[i].day === day && periodList[i].frequency === obj.frequency) {
                flag = false;
                periodList[i].periods.push(p);
                break;
              }
            }
          } else if (period.TYPE === 'WeekdayPeriod') {
            for (const i in periodList) {
              if (periodList[i].frequency === obj.frequency) {
                flag = false;
                periodList[i].periods.push(p);
                break;
              }
            }
          }
        }
        if (flag) {
          obj.periods.push(p);
          periodList.push(obj);
        }
      } else if (period.TYPE === 'MonthlyDatePeriod' || period.TYPE === 'MonthlyLastDatePeriod') {
        obj = {
          frequency: '',
          periods: []
        };
        const secondValue = period.secondOfMonth !== undefined ? period.secondOfMonth :
          (period.lastSecondOfMonth !== undefined ? period.lastSecondOfMonth : 0);

        const hours = secondValue / hour;
        let day = Math.floor(hours / 24) + 1;
        const d = day - 1;

        obj.day = day;
        obj.periods = [];

        if (period.TYPE === 'MonthlyLastDatePeriod') {
          obj.lastSecondOfMonth = d * 24 * 3600;
        } else {
          obj.secondOfMonth = d * 24 * 3600;
        }

        obj.frequency = this.getMonthDays(day, period.TYPE === 'MonthlyLastDatePeriod');
        if (period.TYPE === 'MonthlyLastDatePeriod') {
          obj.day = obj.day > -1 ? obj.day + 1 : obj.day - 1;
          p.startTime = period.lastSecondOfMonth - obj.lastSecondOfMonth;
        } else {
          p.startTime = period.secondOfMonth - obj.secondOfMonth;
        }
        p.text = this.getText(p.startTime, p.duration);
        let flag = true;
        if (periodList.length > 0) {
          for (const i in periodList) {
            if (periodList[i].frequency == obj.frequency) {
              flag = false;
              periodList[i].periods.push(p);
              break;
            }
          }
        }
        if (flag) {
          obj.periods.push(p);
          periodList.push(obj);
        }
      } else if (period.TYPE === 'MonthlyWeekdayPeriod' || period.TYPE === 'MonthlyLastWeekdayPeriod') {
        const hours = (period.secondOfWeeks || 0) / hour;
        const day = Math.floor(hours / 24) + 1;
        const d = day - 1;
        obj = {
          secondOfWeeks: (d * 24 * 3600),
          periods: []
        };
        let specificWeekDay = day % 7;
        let specificWeek = Math.abs((day - specificWeekDay) / 7) + 1;
        if (period.TYPE === 'MonthlyLastWeekdayPeriod') {
          specificWeekDay = 7 + specificWeekDay;
          specificWeek = -(specificWeek);
        }
        obj.frequency = this.getSpecificDay(specificWeek) + ' ' + this.getStringDay((specificWeekDay - 1));
        obj.specificWeekDay = specificWeekDay - 1;
        obj.specificWeek = specificWeek;
        p.startTime = period.secondOfWeeks - obj.secondOfWeeks;
        p.text = this.getText(p.startTime, p.duration);
        let flag = true;
        if (periodList.length > 0) {
          for (const i in periodList) {
            if (periodList[i].frequency == obj.frequency) {
              flag = false;
              periodList[i].periods.push(p);
              break;
            }
          }
        }
        if (flag) {
          obj.periods.push(p);
          periodList.push(obj);
        }
      } else if (period.TYPE === 'SpecificDatePeriod') {
        obj = {
          date: 0,
          frequency: this.coreService.getDateByFormat(period.secondsSinceLocalEpoch * 1000, 'UTC', 'YYYY-MM-DD'),
          periods: []
        };

        obj.date = this.coreService.getUnixTime(this.coreService.getUTCTime(new Date(obj.frequency)));
        p.startTime = (period.secondsSinceLocalEpoch - obj.date);
        if (p.startTime > 86400) {
          p.startTime = p.startTime - 86400;
          obj.date = obj.date + 86400;
          obj.frequency = this.coreService.getStringDate(obj.date * 1000);
        }

        p.text = this.getText(p.startTime, p.duration);
        let flag = true;
        if (periodList.length > 0) {
          for (const i in periodList) {
            if (periodList[i].frequency == obj.frequency) {
              flag = false;
              periodList[i].periods.push(p);
              break;
            }
          }
        }
        if (flag) {
          obj.periods.push(p);
          periodList.push(obj);
        }
      }
    });
  }

  convertRepeatObject(data: any): any {
    const obj: any = {
      TYPE: data.TYPE
    };
    if (data.TYPE === 'Periodic') {
      if (data.offsets) {
        const arr = data.offsets.split(',');
        obj.offsets = [];
        arr.forEach((val: any) => {
          const time = this.convertStringToDuration(val, true);
          if (obj.offsets.indexOf(time) === -1) {
            obj.offsets.push(time);
          }
        });
      }
      if (data.period) {
        obj.period = this.convertStringToDuration(data.period, true);
      }
    } else if (data.TYPE === 'Continuous') {
      if (data.pause) {
        obj.pause = this.convertStringToDuration(data.pause, true);
      }
      if (data.limit) {
        obj.limit = data.limit;
      }
    } else if (data.TYPE === 'Ticking') {
      if (data.interval) {
        obj.interval = this.convertStringToDuration(data.interval, true);
      }
    }
    return obj;
  }

  getTextOfRepeatObject(obj: any): any {
    let str = '';
    const returnObj: any = {
      TYPE: obj.TYPE
    };
    if (obj.TYPE === 'Periodic') {
      if (obj.period) {
        returnObj.period = this.convertDurationToHour(obj.period);
      }
      let isZero = false;
      let offsets = '';
      if (obj.offsets) {
        returnObj.offsets = '';
        obj.offsets.forEach((offset: number, index: number) => {
          if (offset === 0) {
            returnObj.offsets += '0';
            isZero = true;
          } else {
            offsets += this.convertDurationToHour(offset);
            returnObj.offsets += this.convertDurationToHour(offset);
          }
          if (index !== obj.offsets.length - 1) {
            offsets += ', ';
            returnObj.offsets += ', ';
          }
        });
      }
      this.translate.get(!obj.offsets ? 'workflow.admissionTime.label.periodicTextWithoutOffSets' :
        isZero ? 'workflow.admissionTime.label.periodicTextWithOffSetsWithZero' : 'workflow.admissionTime.label.periodicTextWithOffSetsWithoutZero', {
        period: returnObj.period,
        offsets
      }).subscribe(translatedValue => {
        str = translatedValue;
      });
    } else if (obj.TYPE === 'Continuous') {
      if (obj.pause) {
        returnObj.pause = this.convertDurationToHour(obj.pause);
        if (obj.limit) {
          returnObj.limit = obj.limit;
        }
        this.translate.get(obj.limit ? 'workflow.admissionTime.label.continuousTextWithLimit' : 'workflow.admissionTime.label.continuousTextWithoutLimit', {
          pause: returnObj.pause,
          limit: returnObj.limit,
        }).subscribe(translatedValue => {
          str = translatedValue;
        });
      }
    } else if (obj.TYPE === 'Ticking') {
      str = '';
      if (obj.interval) {
        returnObj.interval = this.convertDurationToHour(obj.interval);
        this.translate.get('workflow.admissionTime.label.tickingText', {
          interval: returnObj.interval
        }).subscribe(translatedValue => {
          str = translatedValue;
        });
      }
    }
    returnObj.text = str;
    return returnObj;
  }

  getText(startTime: any, dur: any): string {
    const time = this.convertSecondToTime(startTime);
    const duration = this.convertDurationToHour(dur);
    let str: any;
    this.translate.get('workflow.admissionTime.label.periodBeginText', {
      time,
      duration
    }).subscribe(translatedValue => {
      str = translatedValue;
    });
    return str;
  }

  setJobValue(val: string): void {
    this.jobPath = val;
  }

  getJobValue(): string {
    return this.jobPath;
  }

  getStringDay(day: any): string {
    return (day == 0 ? 'Monday' : day == 1 ? 'Tuesday' : day == 2 ? 'Wednesday' : day == 3 ? 'Thursday' : day == 4 ? 'Friday' : day == 5 ? 'Saturday' : 'Sunday') + ' of a month';
  }

  getStringDayRes(day: any): string {
    return (day == 0 ? 'Monday' : day == 1 ? 'Tuesday' : day == 2 ? 'Wednesday' : day == 3 ? 'Thursday' : day == 4 ? 'Friday' : day == 5 ? 'Saturday' : 'Sunday');
  }

  getSpecificDay(day: any): string {
    if (!day) {
      return '';
    }
    if (day == 1) {
      return 'first';
    } else if (day == 2) {
      return 'second';
    } else if (day == 3) {
      return 'third';
    } else if (day == 4) {
      return 'fourth';
    } else if (day == -1) {
      return 'last';
    } else if (day == -2) {
      return 'second last';
    } else if (day == -3) {
      return 'third last';
    } else if (day == -4) {
      return 'fourth last';
    } else {
      return '';
    }
  }

  getMonthDays(month: any, isLast: any): string {
    let str = isLast ? 'last ' : '';
    if (month == 0 && isLast) {

    } else if (Math.abs(month) == 1 || Math.abs(month) == 31) {
      str = str + Math.abs(month) + 'st';
    } else if (Math.abs(month) == 2) {
      str = str + Math.abs(month) + 'nd';
    } else if (Math.abs(month) == 3) {
      str = str + Math.abs(month) + 'rd';
    } else {
      str = str + Math.abs(month) + 'th';
    }
    return str + ' day of a month';
  }

  convertListToAdmissionTime(list: any): Array<any> {
    let arr: any[] = [];
    list.forEach((item: any) => {
      if (item.periods) {
        item.periods.forEach((period: any) => {
          if (!period.startTime) {
            period.startTime = 0;
          }
          const obj: any = {
            TYPE: item.frequency ? 'WeekdayPeriod' : 'DailyPeriod'
          };
          if (item.secondOfMonth != undefined && item.secondOfMonth !== null) {
            obj.TYPE = 'MonthlyDatePeriod';
            obj.secondOfMonth = item.secondOfMonth + period.startTime;
          } else if (item.lastSecondOfMonth != undefined) {
            obj.TYPE = 'MonthlyLastDatePeriod';
            obj.lastSecondOfMonth = item.lastSecondOfMonth + period.startTime;
          } else if (item.secondOfWeeks != undefined) {
            obj.TYPE = item.secondOfWeeks < 0 ? 'MonthlyLastWeekdayPeriod' : 'MonthlyWeekdayPeriod';
            obj.secondOfWeeks = item.secondOfWeeks + period.startTime;
          } else if (item.date != undefined) {
            obj.TYPE = 'SpecificDatePeriod';
            obj.secondsSinceLocalEpoch = (item.date + period.startTime);
          }

          if (obj.TYPE === 'WeekdayPeriod') {
            obj.secondOfWeek = ((item.secondOfWeek || item.secondOfDay || 0) + period.startTime);
          } else if (obj.TYPE === 'DailyPeriod') {
            obj.secondOfDay = ((item.secondOfDay || 0) + period.startTime);
          }
          obj.duration = period.duration;
          arr.push(obj);
        });
      }
    });

    return arr;
  }

  convertAdmissionTimeToList(admissionPeriods: any[], days: any[], frequency: any): any[] {
    const periodList = [];

    if (!admissionPeriods || admissionPeriods.length === 0) {
      return periodList;
    }

    admissionPeriods.forEach(admissionPeriod => {
      let periodItem: any = {};

      switch (admissionPeriod.TYPE) {
        case 'WeekdayPeriod':
          const dayIndex = Math.floor(admissionPeriod.secondOfWeek / (24 * 3600)) + 1;
          periodItem = {
            day: dayIndex.toString(),
            secondOfWeek: Math.floor(admissionPeriod.secondOfWeek / (24 * 3600)) * (24 * 3600),
            frequency: days[dayIndex] || 'Unknown',
            periods: []
          };

          const relativeStartTime = admissionPeriod.secondOfWeek - periodItem.secondOfWeek;
          periodItem.periods.push({
            startTime: relativeStartTime,
            duration: admissionPeriod.duration,
            text: this.getText(relativeStartTime, admissionPeriod.duration)
          });
          break;

        case 'DailyPeriod':
          periodItem = {
            day: '1',
            secondOfWeek: 0,
            frequency: '',
            periods: []
          };

          periodItem.periods.push({
            startTime: admissionPeriod.secondOfDay || 0,
            duration: admissionPeriod.duration,
            text: this.getText(admissionPeriod.secondOfDay || 0, admissionPeriod.duration)
          });
          break;

        case 'MonthlyDatePeriod':
          const secondOfMonth = admissionPeriod.secondOfMonth !== undefined ? admissionPeriod.secondOfMonth : 0;
          const monthDay = Math.floor(secondOfMonth / (24 * 3600)) + 1;

          periodItem = {
            day: monthDay.toString(),
            secondOfMonth: (monthDay - 1) * 24 * 3600,
            frequency: this.getMonthDays(monthDay, false),
            periods: []
          };

          const monthRelativeStartTime = secondOfMonth - periodItem.secondOfMonth;
          periodItem.periods.push({
            startTime: monthRelativeStartTime,
            duration: admissionPeriod.duration,
            text: this.getText(monthRelativeStartTime, admissionPeriod.duration)
          });
          break;

        case 'MonthlyLastDatePeriod':
          // lastSecondOfMonth = -(day * 86400) + startTime, day 1 = last day (see addMonthdayFrequency):
          // decode with the signed value, Math.abs() would mirror the time (16:00 -> 08:00)
          const lastDayIndex = Math.floor((admissionPeriod.lastSecondOfMonth || 0) / (24 * 3600));
          const lastDay = -lastDayIndex;
          periodItem = {
            day: lastDay.toString(),
            lastSecondOfMonth: lastDayIndex * 24 * 3600,
            frequency: this.getMonthDays(-(lastDay - 1), true),
            periods: []
          };

          const lastMonthRelativeStartTime = (admissionPeriod.lastSecondOfMonth || 0) - (lastDayIndex * 24 * 3600);
          periodItem.periods.push({
            startTime: lastMonthRelativeStartTime,
            duration: admissionPeriod.duration,
            text: this.getText(lastMonthRelativeStartTime, admissionPeriod.duration)
          });
          break;

        case 'MonthlyWeekdayPeriod':
        case 'MonthlyLastWeekdayPeriod':
          // secondOfWeeks = weekDay * 86400 + (week - (week > 0 ? 1 : 0)) * 7 * 86400 + startTime,
          // weekDay 0 = Monday, week 1..4 or -1..-4 (see addSpecificWeekdayFrequency):
          // decode with the signed value, Math.abs() would mirror weekday and time for "last" weeks
          const weekDayIndex = Math.floor((admissionPeriod.secondOfWeeks || 0) / (24 * 3600));
          const weekOffset = Math.floor(weekDayIndex / 7);
          const weekDay = weekDayIndex - (weekOffset * 7);
          const week = weekOffset >= 0 ? weekOffset + 1 : weekOffset;

          periodItem = {
            specificWeekDay: weekDay,
            specificWeek: week,
            secondOfWeeks: weekDayIndex * 24 * 3600,
            frequency: this.getSpecificDay(week) + ' ' + this.getStringDayRes(weekDay),
            periods: []
          };

          const weekdayRelativeStartTime = (admissionPeriod.secondOfWeeks || 0) - (weekDayIndex * 24 * 3600);
          periodItem.periods.push({
            startTime: weekdayRelativeStartTime,
            duration: admissionPeriod.duration,
            text: this.getText(weekdayRelativeStartTime, admissionPeriod.duration)
          });
          break;

        case 'SpecificDatePeriod':
          const specificDate = new Date(admissionPeriod.secondsSinceLocalEpoch * 1000);
          periodItem = {
            date: admissionPeriod.secondsSinceLocalEpoch,
            frequency: this.coreService.getStringDate(specificDate.getTime()),
            periods: []
          };

          const specificRelativeStartTime = admissionPeriod.secondsSinceLocalEpoch % (24 * 3600);
          periodItem.periods.push({
            startTime: specificRelativeStartTime,
            duration: admissionPeriod.duration,
            text: this.getText(specificRelativeStartTime, admissionPeriod.duration)
          });
          break;

        default:
          return;
      }

      const existingIndex = periodList.findIndex(item =>
        item.frequency === periodItem.frequency &&
        item.day === periodItem.day
      );

      if (existingIndex > -1) {
        periodList[existingIndex].periods.push(...periodItem.periods);
      } else {
        periodList.push(periodItem);
      }
    });

    return periodList;
  }

  compareNumbers(a: any, b: any): any {
    return a - b;
  }

  getMonths(month: any): string {
    let str = '';
    if (!month) {
      return '';
    }

    let months: any = month;
    if (!isArray(month)) {
      months = month.toString().split(' ');
    }
    if (months.length == 12) {
      return 'every month';
    }

    months.sort(this.compareNumbers).forEach((value: number) => {
      if (value == 1) {
        str = str + 'Jan,';
      } else if (value == 2) {
        str = str + 'Feb,';
      } else if (value == 3) {
        str = str + 'Mar,';
      } else if (value == 4) {
        str = str + 'Apr,';
      } else if (value == 5) {
        str = str + 'May,';
      } else if (value == 6) {
        str = str + 'Jun,';
      } else if (value == 7) {
        str = str + 'Jul,';
      } else if (value == 8) {
        str = str + 'Aug,';
      } else if (value == 9) {
        str = str + 'Sep,';
      } else if (value == 10) {
        str = str + 'Oct,';
      } else if (value == 11) {
        str = str + 'Nov,';
      } else if (value == 12) {
        str = str + 'Dec';
      }
    });

    if (str.length === 1) {
      return '';
    } else {
      if (str.substring(str.length - 1) == ',') {
        str = str.substring(0, str.length - 1);
      }
    }
    return str;
  }

  private formatDayText(dayNumber: number, isLast: boolean): string {
    if (isLast) {
      return this.getOrdinalNumber(dayNumber) + " last day";
    } else {
      return this.getOrdinalNumber(dayNumber) + " day";
    }
  }


  private getOrdinalNumber(n: number): string {
    const suffixes = ["th", "st", "nd", "rd"];
    const value = n % 100;

    // Special cases for 11, 12, 13
    if (value >= 11 && value <= 13) {
      return n + "th";
    }

    // Regular cases
    const remainder = value % 10;
    const suffix = suffixes[remainder] || suffixes[0];
    return n + suffix;
  }


  getAdmissionFrequencyText(period: any, monthNumbers: number[]): string {
    const monthText = this.getMonths(monthNumbers);
    if (period.specificWeekDay !== undefined && period.specificWeek !== undefined) {
      const weekDay = this.getStringDayRes(period.specificWeekDay);

      const weekPosition = this.getSpecificDay(period.specificWeek);
      return `${weekPosition} ${weekDay} of ${monthText}`;

    } else if (period.secondOfMonth !== undefined || period.lastSecondOfMonth !== undefined) {
      const isLast = period.lastSecondOfMonth !== undefined;
      const dayNumber = Math.abs(parseInt(period.day, 10));
      // for last days: day 1 = last day, day 2 = 1st last day (button "-1") ...
      const dayText = isLast ? (dayNumber <= 1 ? 'last day' : this.formatDayText(dayNumber - 1, true))
        : this.formatDayText(dayNumber, isLast);

      return `${dayText} on ${monthText}`;

    } else if (period.date !== undefined) {
      const dateText = this.coreService.getStringDate(period.date * 1000);
      return `On ${dateText} in ${monthText}`;

    } else {
      if (period.frequency) {
        return `${period.frequency} in ${monthText}`;
      } else {
        return `Every day in ${monthText}`;
      }
    }
  }

  updatePeriod(temp: any, obj: any, period: any): void {
    if (temp.length > 0) {
      for (const i in temp) {
        if (temp[i] && temp[i].frequency == obj.frequency) {
          obj.periods = this.coreService.clone(temp[i].periods);
          temp[i].match = true;
          break;
        }
      }
    }
    if (period) {
      let isCheck = true;
      if (obj.periods.length > 0) {
        obj.periods.forEach((_period: any) => {
          if (_period.text === period.text) {
            isCheck = false;
          }
        });
      }
      if (isCheck) {
        obj.periods.push(period);
      }
    }
  }

  compareAndMergeInstructions(sour: any, targ: any): void {
    if (isArray(sour)) {
      for (let i in sour) {
        sour[i].state = targ[i].state
        if (this.isInstructionCollapsible(sour[i].TYPE)) {
          if (sour[i].then) {
            this.compareAndMergeInstructions(sour[i].then.instructions, targ[i].then.instructions);
          }
          if (sour[i].else) {
            this.compareAndMergeInstructions(sour[i].else.instructions, targ[i].else.instructions);
          }
          if (sour[i].branches && sour[i].branches.length > 0) {
            sour[i].branches.forEach((branch: any, index: number) => {
              this.compareAndMergeInstructions(sour[i].branches[index].instructions, targ[i].branches[index].instructions);
            })
          }
          if (sour[i].instructions) {
            this.compareAndMergeInstructions(sour[i].instructions, targ[i].instructions);
          }
          if (sour[i].catch) {
            this.compareAndMergeInstructions(sour[i].catch.instructions, targ[i].catch.instructions);
          }
        }
      }
    }
  }

  convertJobObject(job: any, isJobTemplate = true): any {
    if (job.executable.TYPE === 'Java' || job.executable.TYPE === 'JavaScript' || job.executable.TYPE === 'Python') {
      job.executable.internalType =
        job.executable.TYPE === 'Java'
          ? 'Java'
          : job.executable.TYPE === 'Python'
            ? 'Python_Graal'
            : 'JavaScript_Graal';
      job.executable.TYPE = 'InternalExecutable';
    }
    if (job.jobResourceNames && (job.jobResourceNames.length == 0 || isEmpty(job.jobResourceNames))) {
      delete job['jobResourceNames'];
    }
    if (isEmpty(job.admissionTimeScheme)) {
      delete job['admissionTimeScheme'];
    }
    if (job.executable && isEmpty(job.executable.login)) {
      delete job.executable['login'];
    }
    if (!job.executable.v1Compatible) {
      if (job.executable.TYPE === 'ShellScriptExecutable') {
        job.executable.v1Compatible = false;
      } else {
        delete job.executable['v1Compatible'];
      }
    }
    if (!isJobTemplate) {
      if (job.agentName1) {
        job.subagentClusterId = job.agentName;
        job.agentName = job.agentName1;
        job = {
          ...{
            agentName: job.agentName1,
            subagentClusterId: job.agentName
          }, ...job
        }
        delete job['agentName1']
      }
      if (job.defaultArguments) {
        if (job.executable.v1Compatible && (job.executable.TYPE === 'ShellScriptExecutable')) {
          job.defaultArguments.forEach((argu: any) => {
            this.coreService.storeExpressionRow(argu, 'V');
          });
          this.coreService.convertArrayToObject(job, 'defaultArguments', true);
        } else {
          delete job['defaultArguments'];
        }
      }
      if (job.executable.arguments) {
        if (job.executable.TYPE === 'InternalExecutable' || job.executable.TYPE === 'Java' || job.executable.TYPE === 'JavaScript' || job.executable.TYPE === 'Python') {
          if (isArray(job.executable.arguments)) {
            job.executable.arguments.forEach((argu: any) => {
              this.coreService.storeExpressionRow(argu, 'E');
            });
            this.coreService.convertArrayToObject(job.executable, 'arguments', true);
          }
        } else {
          delete job.executable['arguments'];
        }
      }
    } else {
      delete job['defaultArguments'];
      delete job['agentName1'];
      delete job['agentName'];
      delete job['subagentClusterId'];
      if (job.executable && job.executable.arguments) {
        this.coreService.convertArrayToObject(job.executable, 'arguments', true);
      }
    }

    if (job.executable && job.executable.jobArguments) {
      if (job.executable.TYPE === 'InternalExecutable' || job.executable.TYPE === 'Java') {
        if (job.executable.jobArguments && isArray(job.executable.jobArguments)) {
          job.executable.jobArguments.forEach((argu: any) => {
            this.coreService.storeExpressionRow(argu, 'E');
          });
          this.coreService.convertArrayToObject(job.executable, 'jobArguments', true);
        }
      } else {
        delete job.executable['jobArguments'];
      }
    }
    this.checkReturnCodes(job);

    if (job.notification && isEmpty(job.notification.mail)) {
      if (!job.notification.types || job.notification.types.length === 0) {
        delete job['notification'];
      } else {
        delete job.notification['mail'];
      }
    }
    if ((job.executable.TYPE === 'InternalExecutable' || job.executable.TYPE === 'Java') && job.executable.internalType !== 'JavaScript_Graal' && job.executable.internalType !== 'Python_Graal') {
      delete job.executable['script'];
      delete job.executable['login'];
    } else if (job.executable.TYPE === 'ShellScriptExecutable' || job.executable.TYPE === 'JavaScript' || job.executable.internalType === 'JavaScript_Graal' || job.executable.TYPE === 'Python' || job.executable.internalType === 'Python_Graal') {
      delete job.executable['className'];
    }
    if (job.executable.env) {
      if (job.executable.TYPE === 'ShellScriptExecutable') {
        if (job.executable.env && isArray(job.executable.env)) {
          job.executable.env.forEach((env: any) => {
            this.coreService.storeExpressionRow(env, 'E');
          });
          this.coreService.convertArrayToObject(job.executable, 'env', true);
        }
      } else {
        delete job.executable['env'];
      }
    }

    if (job.arguments && job.arguments.length > 0) {
      let temp = this.coreService.clone(job.arguments);
      job.arguments = temp.filter((value: any) => {
        delete value.value['invalid'];
        if (value.value.type !== 'String') {
          delete value.value['facet'];
          delete value.value['message'];
        }
        if (!value.value.default && value.value.default !== false && value.value.default !== 0) {
          delete value.value['default'];
        }

        if (value.value.type === 'String' && value.value.default !== undefined) {
          value.value.default = this.coreService.toStoredValue(value.value.default, 'E');
        }

        if (value.value.list) {
          value.value.list = value.value.list.map((obj: { name: string }) => this.coreService.toStoredValue(obj.name, 'E'));
        }
        return !!value.name;
      });
      job.arguments = this.coreService.keyValuePair(job.arguments);
    }
    if (job.arguments) {
      if (job.arguments && isArray(job.arguments)) {
        // only reached with an empty array (a filled one is converted above): removes it
        this.coreService.convertArrayToObject(job, 'arguments', true);
      }
    }

    if (!job.parallelism) {
      job.parallelism = 0;
    }
    if (job.timeout1) {
      job.timeout = this.convertStringToDuration(job.timeout1);
    } else {
      delete job['timeout'];
    }

    if (job.graceTimeout1) {
      job.graceTimeout = this.convertStringToDuration(job.graceTimeout1);
    } else {
      delete job['graceTimeout'];
    }
    delete job.timeout1;
    delete job.graceTimeout1;
    if (!job.arguments || typeof job.arguments === 'string' || job.arguments.length === 0) {
      delete job['arguments'];
    }
    if (job.executable && (!job.executable.arguments || typeof job.executable.arguments === 'string' || job.executable.arguments.length === 0)) {
      delete job.executable['arguments'];
    }
    if (job.executable && (!job.executable.jobArguments || typeof job.executable.jobArguments === 'string' || job.executable.jobArguments.length === 0)) {
      delete job.executable['jobArguments'];
    }
    if (job.executable && (!job.executable.env || typeof job.executable.env === 'string' || job.executable.env.length === 0)) {
      delete job.executable['env'];
    }
    if (job.executable?.returnCodeMeaning) {
      if (job.executable.returnCodeMeaning.warning === '') {
        delete job.executable.returnCodeMeaning['warning'];
      }
      if (job.executable.returnCodeMeaning.warning === 0) {
        job.executable.returnCodeMeaning.warning = '0';
      }
      if ((!job.executable.returnCodeMeaning.warning) && (job.executable.returnCodeMeaning.success == '0' || job.executable.returnCodeMeaning.success == 0)) {
        delete job.executable.returnCodeMeaning['success'];
      }
    }
    if (job.executable?.returnCodeMeaning && isEmpty(job.executable.returnCodeMeaning)) {
      delete job.executable['returnCodeMeaning'];
    }
    return job;
  }

  center(graph): void {
    const dom = document.getElementById('graph');
    let x = 0.5;
    let y = 0.2;
    // Direction from preferences.workflowLayout ('vertical'/'horizontal'), else orientation.
    if (flowDirection(this.preferences.workflowLayout, this.preferences.orientation) === 'horizontal') {
      x = 0.2;
      y = 0.5;
    }
    let flag = true;
    if (graph) {
      if (dom) {
        if (dom.clientWidth !== dom.scrollWidth) {
          x = 0;
        }
        if (dom.clientHeight !== dom.scrollHeight) {
          y = 0;
          flag = false;
        }
      }
      graph.center(true, flag, x, y);
    }
  }

}
