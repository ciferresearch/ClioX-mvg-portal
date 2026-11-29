# Ocean Node Enron sentiment classifier

The classifier implementation comes from [ClioX text_analysis](https://raw.githubusercontent.com/ciferresearch/ClioX/refs/heads/algo/text-analysis-viz-hub/core_components/algo/text_analysis/algorithm/src/implementation/algorithm.py) (source SHA-256 `4248742dae2e5e0bb4920986ae8723cef247e6b60cc4bf7a7ccbbdb605e594fe`). This image loads the model offline and limits preprocessing to four worker processes. The entrypoint reuses the Ocean Node input adapter and checks that `sentiment.json` contains data.

Download `config.json`, `tokenizer_config.json`, `special_tokens_map.json`, `vocab.txt` and `model.safetensors` from the [pinned model revision](https://huggingface.co/nlptown/bert-base-multilingual-uncased-sentiment/tree/8f6f4e3a8f70be4b65d3a4a8762b6d781cda240d) into a separate directory. Build from the repository root with that directory set as `MODEL_DIR`.

```sh
docker build --platform linux/amd64 \
  --build-context model="$MODEL_DIR" \
  -f compute/enron-classifier/Dockerfile \
  -t chriswch/text-analysis:cliox-node-classifier-8f6f4e3 compute
```

Use the commit-pinned raw URL for `compute/enron-classifier/node_main.py` as the algorithm File URL and `python $ALGO` as the command.
