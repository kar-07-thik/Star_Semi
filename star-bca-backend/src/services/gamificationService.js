const User = require('../models/User');
const Submission = require('../models/Submission');

const EARNED_STATUSES = ['FacultyApproved', 'Approved'];

// Rebuild the student's totalPoints and pointsLedger from their earned submissions.
// Keeps User.totalPoints / pointsLedger in sync with the Submission aggregates used
// by the dashboard, leaderboard and points ledger page.
async function syncStudentPoints(studentId) {
  try {
    const student = await User.findById(studentId);
    if (!student || student.role !== 'student') return null;

    const submissions = await Submission.find({ studentId, status: { $in: EARNED_STATUSES } })
      .populate('activityId', 'activityName vertical')
      .sort({ verifiedAt: -1 });

    const totalPoints = submissions.reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);

    const ledgerMap = new Map((student.pointsLedger || []).map((e) => [String(e.submissionId || ''), e]));

    const ledger = submissions.map((s) => {
      const prior = ledgerMap.get(String(s._id));
      return {
        submissionId: s._id,
        activityName: s.activityId?.activityName || prior?.activityName || 'Activity',
        vertical: s.activityId?.vertical || prior?.vertical || '',
        points: s.pointsAwarded || 0,
        type: 'earned',
        note: s.teacherRemarks || prior?.note || '',
        date: s.verifiedAt || s.createdAt || new Date(),
      };
    });

    student.totalPoints = totalPoints;
    student.approvedSubmissions = submissions.length;
    student.totalSubmissions = await Submission.countDocuments({ studentId });
    student.pointsLedger = ledger;
    await student.save();

    return student;
  } catch (error) {
    console.error('Error syncing student points:', error);
    return null;
  }
}

module.exports = {
  EARNED_STATUSES,
  syncStudentPoints,
};
