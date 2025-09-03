 
    const API_KEY = 'fw_3ZSw7T7yeAxeDAKaVaosL8Fr'; // ← Replace for production
    const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';
    const MODEL_ID = 'accounts/fireworks/models/llama-v3p1-8b-instruct';

    const QUESTIONS = [
      { id: 1, text: "I feel energized by social gatherings.", dim: "EI", dir: "E" },
      { id: 2, text: "I prefer deep, one-on-one conversations over group chats.", dim: "EI", dir: "I" },
      { id: 3, text: "I trust concrete facts more than abstract theories.", dim: "SN", dir: "S" },
      { id: 4, text: "I enjoy imagining possibilities beyond what exists.", dim: "SN", dir: "N" },
      { id: 5, text: "When deciding, I prioritize logic over harmony.", dim: "TF", dir: "T" },
      { id: 6, text: "I consider people’s feelings more than strict logic.", dim: "TF", dir: "F" },
      { id: 7, text: "I like clear plans and closure.", dim: "JP", dir: "J" },
      { id: 8, text: "I’m comfortable adapting as I go.", dim: "JP", dir: "P" },
    ];
    const SCALE = [
      { label: "1", title: "Strongly disagree", value: 1 },
      { label: "2", title: "Disagree",          value: 2 },
      { label: "3", title: "Neutral",           value: 3 },
      { label: "4", title: "Agree",             value: 4 },
      { label: "5", title: "Strongly agree",    value: 5 },
    ];

    let index = 0;
    const answers = new Map(); // q.id -> 1..5

    const qText = document.getElementById('question-text');
    const choicesEl = document.getElementById('choices');
    const nextBtn = document.getElementById('next-btn');
    const backBtn = document.getElementById('back-btn');
    const progressBar = document.getElementById('progress-bar');
    const progressLabel = document.getElementById('progress-label');
    const loading = document.getElementById('loading');
    const qArea = document.getElementById('question-area');
    const result = document.getElementById('result');
    const typeCode = document.getElementById('type-code');
    const typeTitle = document.getElementById('type-title');
    const typeSummary = document.getElementById('type-summary');
    const traitRows = document.getElementById('trait-rows');
    const retryBtn = document.getElementById('retry-btn');
    const copyBtn = document.getElementById('copy-btn');

    const chat = document.getElementById('chat');
    const chatBox = document.getElementById('chat-box');
    const inputBox = document.getElementById('input-box');
    const sendButton = document.getElementById('send-button');

    // --- Init ---
    renderQuestion();

    backBtn.addEventListener('click', () => {
      index = Math.max(0, index - 1);
      renderQuestion();
    });

    nextBtn.addEventListener('click', async () => {
      // Require a selection
      const q = QUESTIONS[index];
      if (!answers.has(q.id)) return;

      if (index < QUESTIONS.length - 1) {
        index += 1;
        renderQuestion();
      } else {
        // Finished — analyze
        qArea.style.display = 'none';
        loading.style.display = '';
        try {
          const localProfile = computeLocalProfile();
          const fw = await analyzeWithFireworks(localProfile);
          showResult(fw ?? localProfile, fw ? 'ai' : 'local');
        } catch (e) {
          console.error(e);
          const fallback = computeLocalProfile();
          showResult(fallback, 'local', e);
        } finally {
          loading.style.display = 'none';
          result.style.display = '';
          chat.style.display = ''; // show follow-up chat after result
        }
      }
    });

    retryBtn.addEventListener('click', () => {
      answers.clear();
      index = 0;
      traitRows.innerHTML = '';
      result.style.display = 'none';
      chat.style.display = 'none';
      qArea.style.display = '';
      renderQuestion();
    });

    copyBtn.addEventListener('click', async () => {
      const text = `${typeCode.textContent} – ${typeTitle.textContent}\n\n${typeSummary.textContent}`;
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => (copyBtn.textContent = 'Copy summary'), 1500);
      } catch { /* ignore */ }
    });

    // Optional follow-up chat using the same model
    if (sendButton) {
      sendButton.addEventListener('click', async () => {
        const msg = (inputBox.value || '').trim();
        if (!msg) return;
        appendChat('You', msg);
        inputBox.value = '';
        try {
          const res = await callFireworks([
            systemPromptForChat(),
            { role: 'user', content: msg }
          ]);
          const content = res?.choices?.[0]?.message?.content || '(no reply)';
          appendChat('Coach', content);
        } catch (err) {
          appendChat('System', 'Sorry, the AI request failed.', 'warn');
          console.error(err);
        }
      });
    }

    function renderQuestion() {
      const q = QUESTIONS[index];
      qText.textContent = q.text;

      // progress
      progressLabel.textContent = `Q ${index + 1} / ${QUESTIONS.length}`;
      progressBar.style.setProperty('--pct', `${(index) / (QUESTIONS.length - 1) * 100}%`);

      // choices
      choicesEl.innerHTML = '';
      SCALE.forEach(opt => {
        const div = document.createElement('div');
        div.className = 'choice';
        div.setAttribute('title', opt.title);
        div.dataset.value = String(opt.value);
        const selected = answers.get(q.id) === opt.value;
        div.dataset.active = selected ? 'true' : 'false';
        div.textContent = opt.label;
        div.addEventListener('click', () => {
          answers.set(q.id, opt.value);
          // update active state
          [...choicesEl.children].forEach(c => c.dataset.active = 'false');
          div.dataset.active = 'true';
          nextBtn.disabled = false;
        });
        choicesEl.appendChild(div);
      });

      backBtn.disabled = index === 0;
      nextBtn.textContent = index === QUESTIONS.length - 1 ? 'Finish' : 'Next';
      nextBtn.disabled = !answers.has(q.id);
    }

    function computeLocalProfile() {
      const sums = { E:0, I:0, S:0, N:0, T:0, F:0, J:0, P:0 };
      QUESTIONS.forEach(q => {
        const v = answers.get(q.id) ?? 3; // neutral if missing
        const delta = v - 3; // -2..+2
        sums[q.dir] += delta;
      });
      const code = [
        sums.E >= sums.I ? 'E' : 'I',
        sums.S >= sums.N ? 'S' : 'N',
        sums.T >= sums.F ? 'T' : 'F',
        sums.J >= sums.P ? 'J' : 'P',
      ].join('');

      function pct(a, b) {
        const range = Math.max(1, Math.abs(a) + Math.abs(b));
        const p = Math.round(((a + 2) / (range + 4)) * 100); // smooth a bit
        return Math.min(100, Math.max(0, p));
      }
      const traits = {
        EI: { left: 'E', right: 'I', value: pct(sums.E, sums.I) },
        SN: { left: 'S', right: 'N', value: pct(sums.S, sums.N) },
        TF: { left: 'T', right: 'F', value: pct(sums.T, sums.F) },
        JP: { left: 'J', right: 'P', value: pct(sums.J, sums.P) },
      };

      return {
        source: 'local',
        type: code,
        title: titleForType(code),
        summary: summaryForType(code),
        traits
      };
    }

    async function analyzeWithFireworks(localProfile) {
      const qa = QUESTIONS.map(q => ({
        id: q.id, text: q.text, answer: answers.get(q.id) ?? 3
      }));

      const sys = {
        role: 'system',
        content:
`You are an expert organizational psychologist. Given 8 Likert answers (1=Strongly disagree .. 5=Strongly agree), determine an MBTI-style type (e.g., INTJ). Keep it practical and concise. Output STRICT JSON ONLY in this schema:

{
  "type": "ENTP",
  "title": "Optional short label",
  "summary": "Max 120 words, plain text.",
  "traits": {
    "EI": {"left":"E","right":"I","value": 0..100},
    "SN": {"left":"S","right":"N","value": 0..100},
    "TF": {"left":"T","right":"F","value": 0..100},
    "JP": {"left":"J","right":"P","value": 0..100}
  },
  "advice": ["tip 1","tip 2","tip 3"]
}

If unsure, you may use the local guess provided but improve the summary. Do NOT include code fences.`
      };

      const user = {
        role: 'user',
        content:
`Answers (1..5):
${qa.map(r => `Q${r.id}: ${r.answer} — ${r.text}`).join('\n')}

Local guess (fallback):
${JSON.stringify(localProfile)}`
      };

      const res = await callFireworks([sys, user]);
      const content = res?.choices?.[0]?.message?.content || '';
      const parsed = safeParseJSON(content);
      if (!parsed) throw new Error('Could not parse AI response as JSON.');
      return { ...parsed, source: 'ai' };
    }

    async function callFireworks(messages) {
      const r = await fetch(FIREWORKS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`
        },
        body: JSON.stringify({
          model: MODEL_ID,
          messages,
          temperature: 0.2,
        })
      });
      if (!r.ok) {
        const t = await r.text().catch(() => '');
        throw new Error(`Fireworks error ${r.status}: ${t}`);
      }
      return r.json();
    }

    function safeParseJSON(text) {
      try { return JSON.parse(text); } catch {}
      const m = text.match(/\{[\s\S]*\}$/);
      if (m) { try { return JSON.parse(m[0]); } catch {} }
      return null;
    }

    function showResult(profile, source, error) {
      typeCode.textContent = profile.type || '—';
      typeTitle.textContent = (profile.title || titleForType(profile.type || '')) || 'Personality Type';
      typeSummary.textContent = profile.summary || summaryForType(profile.type || '');

      traitRows.innerHTML = '';
      const order = ['EI','SN','TF','JP'];
      order.forEach(key => {
        const t = profile.traits?.[key];
        if (!t) return;
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = `
          <div class="pair"><span>${t.left}</span><span>${t.right}</span></div>
          <div class="meter" style="--value:${clamp(t.value,0,100)}"><span style="width:${clamp(t.value,0,100)}%"></span></div>
        `;
        traitRows.appendChild(row);
      });

      if (Array.isArray(profile.advice) && profile.advice.length) {
        const el = document.createElement('div');
        el.innerHTML = '<strong>Tips:</strong> ' + profile.advice.map(s => `• ${s}`).join('  ');
        typeSummary.after(el);
        el.className = 'muted';
        el.id = 'type-advice';
      } else {
        document.getElementById('type-advice').textContent = '';
      }

      if (error) appendChat('System', 'Using local scoring due to AI error.', 'warn');
      else if (source === 'ai') appendChat('System', 'Summary generated by AI.', 'fine');
    }

    function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

    function appendChat(who, text, cls='') {
      if (!chatBox) return;
      const line = document.createElement('div');
      line.className = `line ${cls}`;
      line.innerHTML = `<strong>${who}:</strong> ${escapeHTML(text).replace(/\n/g,'<br/>')}`;
      chatBox.appendChild(line);
      chatBox.scrollTop = chatBox.scrollHeight;
    }
    function systemPromptForChat() {
      const type = typeCode.textContent || '';
      const summary = typeSummary.textContent || '';
      return {
        role: 'system',
        content: `You are a friendly career & relationship coach. The user is ${type}. Keep answers practical, 80-120 words max. Their summary: ${summary}`
      };
    }
    function escapeHTML(s) {
      return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    function titleForType(code) {
      const map = {
        INTJ: 'Architect', INTP: 'Analyst', ENTJ: 'Commander', ENTP: 'Debater',
        INFJ: 'Advisor',   INFP: 'Mediator', ENFJ: 'Protagonist', ENFP: 'Campaigner',
        ISTJ: 'Inspector', ISFJ: 'Defender', ESTJ: 'Director',    ESFJ: 'Consul',
        ISTP: 'Crafter',   ISFP: 'Composer',  ESTP: 'Entrepreneur', ESFP: 'Entertainer'
      };
      return map[code] || '';
    }
    function summaryForType(code) {
      const base = {
        INTJ: "Strategic, independent, and future-oriented; values logic and structure while pursuing long-term visions.",
        INTP: "Curious problem-solver who loves ideas, patterns, and elegant explanations; prefers autonomy.",
        ENTJ: "Decisive and organized leader; sets bold goals and mobilizes people and systems to reach them.",
        ENTP: "Quick, inventive, and debate-friendly; thrives on change, options, and challenging assumptions.",
        INFJ: "Insightful and values-driven; mentors others with empathy while staying true to a personal vision.",
        INFP: "Idealistic and compassionate; guided by values and creativity, seeking meaning in work and life.",
        ENFJ: "Warm organizer; reads people well and enjoys coordinating efforts toward shared growth.",
        ENFP: "Enthusiastic connector; energized by possibilities and people, with a flexible, imaginative style.",
        ISTJ: "Reliable, detail-focused, and practical; prefers clear procedures and steady execution.",
        ISFJ: "Supportive, conscientious caretaker; blends loyalty with quiet diligence and empathy.",
        ESTJ: "Efficient, results-driven organizer who values order, standards, and follow-through.",
        ESFJ: "Community-minded coordinator; attentive to people’s needs and harmony in groups.",
        ISTP: "Hands-on troubleshooter; calm under pressure and motivated by solving real-world problems.",
        ISFP: "Sensitive, adaptable creator; expresses values through action, aesthetics, and kindness.",
        ESTP: "Energetic doer; pragmatic, bold, and action-first with a knack for improvisation.",
        ESFP: "Vibrant, present-focused performer; brings fun and positivity while staying practical."
      };
      return base[code] || "A balanced, adaptable mix of traits across energy, information, decisions, and structure.";
    }
