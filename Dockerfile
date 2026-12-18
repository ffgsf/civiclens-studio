FROM python:3.12-slim
WORKDIR /opt/civic
ENV PYTHONUTF8=1 PYTHONDONTWRITEBYTECODE=1 LANGSMITH_TRACING=false HF_HUB_OFFLINE=1 CIVIC_RUNTIME=/var/lib/civic CIVIC_KB_DIR=/models/bge
COPY requirements-lock.txt .
RUN python -m pip install --no-cache-dir -r requirements-lock.txt && useradd --system --uid 10420 -m civic && mkdir -p /var/lib/civic && chown civic /var/lib/civic
COPY *.py ./
COPY web/ web/
COPY knowledge/ knowledge/
COPY skills/ skills/
USER civic
EXPOSE 8765
CMD ["python","-m","uvicorn","app:app","--host","0.0.0.0","--port","8765","--workers","1"]
