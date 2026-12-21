-- Courses Q14 (Ritwick, 21 Dec 2026): learners get 3 months, not 12, to finish the chapters.
-- New enrolments use LIMITS.courseFinishMonths = 3. Move enrolments still working through the chapters
-- from the old 12-month deadline to 3 months from when they started.
UPDATE course_enrolments
   SET finish_by = LEAST(finish_by, enrolled_at + interval '3 months')
 WHERE chapters_done_at IS NULL;
