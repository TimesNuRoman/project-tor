import { createServer } from 'node:http';

// Мини-апстрим MiniMax: отдаёт SSE с операциями над макетом.
const ops = {
  summary: 'Собрал экран',
  ops: [
    {
      op: 'add_node',
      node: {
        id: 'n_hdr',
        type: 'rect',
        name: 'Шапка',
        x: 40,
        y: 40,
        w: 1080,
        h: 72,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: '#14161A',
        stroke: null,
        strokeWidth: 1,
        radius: 12
      }
    },
    {
      op: 'add_node',
      node: {
        id: 'n_title',
        type: 'text',
        name: 'Заголовок',
        x: 40,
        y: 180,
        w: 700,
        h: 90,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: '#14161A',
        stroke: null,
        strokeWidth: 1,
        radius: 0,
        text: 'Лендинг для курса',
        fontSize: 48,
        fontWeight: 800,
        fontFamily: 'Manrope, system-ui, sans-serif',
        align: 'left',
        lineHeight: 1.15
      }
    }
  ]
};

createServer((req, res) => {
  if (req.url.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'mock-model' }] }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const chunks = ['Собираю экран.\n\n', JSON.stringify(ops)];
  let i = 0;
  const timer = setInterval(() => {
    if (i < chunks.length) {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: chunks[i] } }] }) + '\n\n');
      i++;
    } else {
      res.write('data: [DONE]\n\n');
      res.end();
      clearInterval(timer);
    }
  }, 120);
}).listen(8795, '127.0.0.1', () => console.log('mock upstream on 8795'));
