// This entry runs directly in Node for both the source and compiled API.
const { parentPort, workerData } = require('node:worker_threads');
const { createWorker, OEM, PSM } = require('tesseract.js');

async function read() {
  const worker = await createWorker('eng+ara', OEM.LSTM_ONLY, {
    langPath: workerData.langPath,
    cacheMethod: 'none',
    errorHandler: () => {},
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const result = await worker.recognize(Buffer.from(workerData.input));
    return result.data.text;
  } finally {
    await worker.terminate();
  }
}

read().then(
  (text) => parentPort.postMessage(text),
  () => parentPort.postMessage(null),
);
