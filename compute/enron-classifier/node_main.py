"""Run the Enron classifier on Ocean Node and verify the sentiment artifact."""
import json
from pathlib import Path
from runpy import run_path

if __name__ == '__main__':
    run_path('/algorithm/src/node_runner.py', run_name='__main__')
    sentiment = json.loads(Path('/data/outputs/sentiment.json').read_text())
    if not isinstance(sentiment, list) or not any(
        item.get('values') for item in sentiment if isinstance(item, dict)
    ):
        raise RuntimeError('Classifier produced no sentiment data')
    print('CLIOX_ENRON_SENTIMENT_COMPLETED', flush=True)
