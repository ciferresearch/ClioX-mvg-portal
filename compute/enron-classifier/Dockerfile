FROM chriswch/text-analysis@sha256:e67703ab7cb6dd40596dc208e81f605a069d4c46578ca273a81619f2c7d5f328
USER root
RUN python -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu 'torch==2.6.0+cpu' \
    && python -m pip install --no-cache-dir 'transformers==4.50.0'
COPY --from=model / /opt/enron-sentiment-model/
RUN echo '0435c6c12c80a0a2206137c9fa8f6478fce4f4de88ac3d43d0f0e0da3c8c767b  /opt/enron-sentiment-model/model.safetensors' | sha256sum -c -
COPY enron-node/node_main.py /algorithm/src/node_runner.py
COPY enron-classifier/algorithm.py /algorithm/src/implementation/algorithm.py
COPY enron-classifier/node_main.py /algorithm/src/main.py
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
RUN python -c "from transformers import AutoTokenizer, AutoModelForSequenceClassification; path='/opt/enron-sentiment-model'; AutoTokenizer.from_pretrained(path, local_files_only=True); AutoModelForSequenceClassification.from_pretrained(path, local_files_only=True)"
CMD ["python", "/algorithm/src/main.py"]
