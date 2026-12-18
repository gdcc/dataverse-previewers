import { MultiDirectedGraph } from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';

self.onmessage = ({ data }) => {
  try {
    const graph = new MultiDirectedGraph();
    graph.import(data);
    const positions = forceAtlas2(graph, {
      iterations: 100,
      settings: {
        ...forceAtlas2.inferSettings(graph),
        barnesHutOptimize: true,
      },
    });
    if (Object.values(positions).some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) {
      throw new Error('The layout produced invalid node positions.');
    }
    self.postMessage({ type: 'done', positions });
  } catch (reason) {
    self.postMessage({
      type: 'error',
      message: reason instanceof Error ? reason.message : 'The force-directed layout failed.',
    });
  }
};
