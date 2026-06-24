(function () {
  window.DrawParty = {
    phaseNames: {
      lobby: "Lobby",
      prompt_select: "Pick",
      drawing: "Draw",
      countdown: "Locked",
      results: "Results"
    },
    colors: ["#101018", "#e63246", "#2176ff", "#12a150", "#ffbf24", "#7c3aed", "#ff7a1a", "#ffffff"],
    clearCanvas(canvas) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    },
    drawStroke(canvas, stroke) {
      const points = stroke.points || [];
      if (!points.length) return;
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      ctx.moveTo(points[0].x * canvas.width, points[0].y * canvas.height);
      for (const point of points.slice(1)) {
        ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
      }
      if (points.length === 1) {
        ctx.lineTo(points[0].x * canvas.width + 0.01, points[0].y * canvas.height + 0.01);
      }
      ctx.stroke();
      ctx.restore();
    },
    renderAll(canvas, strokes) {
      window.DrawParty.clearCanvas(canvas);
      for (const stroke of strokes || []) window.DrawParty.drawStroke(canvas, stroke);
    },
    escapeHtml(text) {
      return String(text || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
    }
  };
})();
