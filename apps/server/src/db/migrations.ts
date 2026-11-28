export interface Migration {
  version: number;
  statements: string[];
}

export const migrations: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE question_groups (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_question_groups_position ON question_groups(position)`,

      `CREATE TABLE questions (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES question_groups(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_questions_group ON questions(group_id, position)`,

      `CREATE TABLE solution_steps (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        step_order INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (question_id, step_order)
      )`,
      `CREATE INDEX idx_solution_steps_question ON solution_steps(question_id, step_order)`,

      `CREATE TABLE sub_conversations (
        id TEXT PRIMARY KEY,
        entry_step_id TEXT NOT NULL UNIQUE REFERENCES solution_steps(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,

      `CREATE TABLE conversation_turns (
        id TEXT PRIMARY KEY,
        sub_conversation_id TEXT NOT NULL REFERENCES sub_conversations(id) ON DELETE CASCADE,
        user_message TEXT NOT NULL,
        assistant_message TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        archive_status TEXT NOT NULL DEFAULT 'unarchived',
        tag_status TEXT NOT NULL DEFAULT 'tagged',
        tag_input_tokens INTEGER,
        tag_output_tokens INTEGER,
        chat_input_tokens INTEGER,
        chat_output_tokens INTEGER
      )`,
      `CREATE INDEX idx_conversation_turns_sub ON conversation_turns(sub_conversation_id, created_at)`,

      `CREATE TABLE turn_step_tags (
        id TEXT PRIMARY KEY,
        turn_id TEXT NOT NULL REFERENCES conversation_turns(id) ON DELETE CASCADE,
        step_id TEXT NOT NULL REFERENCES solution_steps(id) ON DELETE CASCADE,
        relevance TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE (turn_id, step_id)
      )`,
      `CREATE INDEX idx_turn_step_tags_turn ON turn_step_tags(turn_id)`,

      `CREATE TABLE solution_explanations (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        summary TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed',
        error_message TEXT,
        created_at INTEGER NOT NULL,
        input_tokens INTEGER,
        output_tokens INTEGER,
        prompt_system TEXT,
        prompt_user TEXT,
        prompt_estimated_tokens INTEGER
      )`,
      `CREATE INDEX idx_solution_explanations_question ON solution_explanations(question_id, created_at)`,

      `CREATE TABLE explanation_turns (
        explanation_id TEXT NOT NULL REFERENCES solution_explanations(id) ON DELETE CASCADE,
        turn_id TEXT NOT NULL REFERENCES conversation_turns(id) ON DELETE CASCADE,
        PRIMARY KEY (explanation_id, turn_id)
      )`,

      `CREATE TABLE app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 2,
    statements: [
      `CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `ALTER TABLE conversation_turns
        ADD COLUMN generation_status TEXT NOT NULL DEFAULT 'completed'`,
    ],
  },
  {
    version: 3,
    statements: [
      `CREATE TABLE solution_revisions (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        revision_number INTEGER NOT NULL,
        steps TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        created_by TEXT NOT NULL,
        UNIQUE (question_id, revision_number)
      )`,
      `CREATE INDEX idx_solution_revisions_question
        ON solution_revisions(question_id, revision_number)`,
    ],
  },
  {
    version: 4,
    statements: [
      `CREATE TABLE archive_proposals (
        id TEXT PRIMARY KEY,
        sub_conversation_id TEXT NOT NULL REFERENCES sub_conversations(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending',
        summary TEXT NOT NULL,
        changes TEXT NOT NULL,
        source_turn_ids TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        applied_at INTEGER
      )`,
      `CREATE INDEX idx_archive_proposals_question
        ON archive_proposals(question_id, created_at)`,
    ],
  },
  {
    version: 5,
    statements: [
      `CREATE TABLE assets (
        id TEXT PRIMARY KEY,
        storage_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        status TEXT NOT NULL DEFAULT 'ready',
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_assets_sha256 ON assets(sha256)`,

      `CREATE TABLE question_assets (
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        role TEXT NOT NULL DEFAULT 'original',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (question_id, asset_id)
      )`,
      `CREATE INDEX idx_question_assets_question
        ON question_assets(question_id, position)`,

      `ALTER TABLE questions ADD COLUMN image_policy TEXT NOT NULL DEFAULT 'auto'`,

      `CREATE TABLE ai_context_snapshots (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL,
        task_type TEXT NOT NULL,
        image_policy TEXT NOT NULL,
        included_asset_ids TEXT NOT NULL,
        selection_reason TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_ai_context_snapshots_question
        ON ai_context_snapshots(question_id, created_at)`,
    ],
  },
  {
    // 归档提案功能移除：清空提案表与轮次归档标记列（详见 v1 建表结构）
    version: 6,
    statements: [
      `DROP TABLE archive_proposals`,
      `ALTER TABLE conversation_turns DROP COLUMN archive_status`,
    ],
  },
  {
    // 讨论消息图片：轮次与资源的关联表（发送图片的讨论轮次持久化附图）
    version: 7,
    statements: [
      `CREATE TABLE turn_assets (
        turn_id TEXT NOT NULL REFERENCES conversation_turns(id) ON DELETE CASCADE,
        asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (turn_id, asset_id)
      )`,
      `CREATE INDEX idx_turn_assets_turn ON turn_assets(turn_id, position)`,
    ],
  },
  {
    // AI 请求日志：设置页用量统计（请求数 / token 热力图）的统一数据源。
    // 连接测试不计入；失败请求 ok=0 也计数（usage 可为空）。
    version: 8,
    statements: [
      `CREATE TABLE ai_requests (
        id TEXT PRIMARY KEY,
        task_type TEXT NOT NULL,
        model TEXT NOT NULL,
        profile_id TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        ok INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_ai_requests_created_at ON ai_requests(created_at)`,
    ],
  },
  {
    // 试卷分组：题组之下的二级分组。为存量题组各补一个默认试卷分组，
    // 并把已有题目全部归入该默认试卷分组。
    version: 9,
    statements: [
      `CREATE TABLE paper_groups (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES question_groups(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_paper_groups_group ON paper_groups(group_id, position)`,

      `ALTER TABLE questions ADD COLUMN paper_group_id TEXT REFERENCES paper_groups(id) ON DELETE SET NULL`,

      `INSERT INTO paper_groups (id, group_id, title, position, created_at, updated_at)
       SELECT lower(hex(randomblob(16))), g.id, '默认试卷', 0, g.created_at, g.updated_at
       FROM question_groups g`,

      `UPDATE questions SET paper_group_id = (
         SELECT pg.id FROM paper_groups pg
         WHERE pg.group_id = questions.group_id
         ORDER BY pg.position LIMIT 1
       ) WHERE paper_group_id IS NULL`,
    ],
  },
  {
    // 批注：题目级（step_id 为 NULL）与步骤级的人工笔记。
    // 步骤级批注随步骤删除/重建级联清空，题目级随题目级联删除。
    version: 10,
    statements: [
      `CREATE TABLE annotations (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        step_id TEXT REFERENCES solution_steps(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_annotations_question ON annotations(question_id)`,
    ],
  },
];
