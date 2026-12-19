FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -u 18001 -M paw && mkdir /data && chown paw /data
COPY server.py store.py ./
COPY ui/ ui/
ENV PAW_DATA=/data PYTHONDONTWRITEBYTECODE=1 PYTHONUTF8=1
USER paw
ENTRYPOINT ["python","-u","server.py"]
CMD ["--no-browser"]
