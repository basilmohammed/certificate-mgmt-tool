export type DocType = 'certificate' | 'hall_ticket' | 'mark_list';
export type InputMode = 'excel' | 'manual';

export interface Profile {
    id: string;
    doc_type: DocType;
    board: string;
    project_code: string;
    name: string;
    required_columns: string[];
    grouped_by?: string;
    default_orientation: 'portrait' | 'landscape';
    default_page_size: { width: number; height: number; unit: 'mm' | 'in' };
    overrides?: {
        template_image: string | null;
        orientation: 'portrait' | 'landscape' | null;
    };
    has_template: boolean;
}

export interface DataRow {
    _row_id: number;
    _selected: boolean;
    [column: string]: string | number | boolean;
}

export interface PagePreset {
    id: string;
    name: string;
    width: number;
    height: number;
    unit: 'mm' | 'in';
    offset_x_mm: number;
    offset_y_mm: number;
}