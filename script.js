// 전공, 과목 파일 불러오기
const coursesUrl = './courses.json';
const majorsUrl = './majors.json';

// 전역 변수
let allCourses = []; // 강의 원본 배열(courses.json)
let majorsData = {}; //전공 요건 데이터(majors.json)
let courseMap = new Map(); // 과목 정보 매핑(과목 코드)
let groupedCourses = new Map(); // 분반 map 객체


let completedCoursesState = new Set(); // 이수한 과목의 course_code를 저장
let plannedCoursesState = new Set(); // 계획한 과목의 course_code를 저장


// 초기 설정
document.addEventListener('DOMContentLoaded', initialize);
// courses.json과 majors.json 파일 동시 호출
async function initialize() {
    try {
        const [coursesResponse, majorsResponse] = await Promise.all([
            fetch(coursesUrl),
            fetch(majorsUrl)
        ]);

        // 데이터 로딩 실패 시 경고 문구
        if (!coursesResponse.ok) throw new Error('강의 데이터 불러오기를 실패하였습니다! 다시 시도해주세요:(');
        if (!majorsResponse.ok) throw new Error('전공 데이터 불러오기를 실패하였습니다! 다시 시도해주세요:(');

        // json 데이터 전역 변수에 저장
        allCourses = await coursesResponse.json();
        majorsData = await majorsResponse.json();

        // 강의 데이터 전처리
        preprocessCourses();
        populateMajors();

        // 렌더링 전에 URL 파라미터로 상태 복원
        applyStateFromUrl();

        //로딩 메세지 숨김
        document.getElementById('loading-text').style.display = 'none';

        //전체 화면 목록 보여줌
        renderCourses(Array.from(groupedCourses.values()));
        setupEventListeners();

        // URL 상태가 있었다면 계산 실행
        if (new URLSearchParams(window.location.search).has('major')) {
            calculateAndRender();
        }

    } catch (error) {
        console.error("초기화에 실패하였습니다! 다시 시도해주세요:(", error);
        document.getElementById('course-list').innerHTML = `<p class="text-red-500 text-center">${error.message}</p>`;
    }
}


//과목 MAP 정렬
function preprocessCourses() {
    allCourses.forEach(course => {
        // courseMap에 과목 정보 저장
        if (!courseMap.has(course.course_code)) {
            courseMap.set(course.course_code, course);
        }
        // groupedCourses에 분반 정보 추가
        if (groupedCourses.has(course.course_code)) {
            groupedCourses.get(course.course_code).sections.push(course.section); // 이미 있으면 분반 정보만 추가
        } else {
            groupedCourses.set(course.course_code, { ...course, sections: [course.section] }); // 없으면 과목 정보도 추가
        }
    });
}


function setupEventListeners() {
    // 전공 선택 바꾸면 졸업 요건 다시 계산
    document.getElementById('major-select').addEventListener('change', calculateAndRender);
    document.getElementById('course-list').addEventListener('click', (e) => {
        const target = e.target; // 클릭한 대상
        const card = target.closest('.course-card'); // 가장 가까운 요소를 선택
        if (!card) return; // 만약 카드가 아니면 중지

        const checkbox = card.querySelector('.completed-checkbox');
        const courseCode = checkbox.dataset.courseCode;

        // Case 1) 실라버스 버튼 클릭
        if (target.closest('.syllabus-btn')) {
            e.preventDefault();  // 카드 선택 안하도록 함
            openPdfModal(courseCode); // 실라버스 열기
            return;
        }

        // Case 2) 계획 버튼 클릭
        if (target.closest('.plan-btn')) {
            e.preventDefault();
            if (plannedCoursesState.has(courseCode)) {
                plannedCoursesState.delete(courseCode);
            } else {
                plannedCoursesState.add(courseCode);
                completedCoursesState.delete(courseCode); // 계획 과목은 이수 상태에서 해제
            }
            // 카드 UI 즉시 업데이트
            checkbox.checked = false;
            card.classList.toggle('planned-course', plannedCoursesState.has(courseCode));
            calculateAndRender();
            return;
        }

        // Case 3) 과목 선택 (카드, 레이블, 체크박스 클릭)
        // setTimeout을 사용해 브라우저가 체크박스 상태를 먼저 변경하도록 기다림
        setTimeout(() => {
            if (checkbox.checked) {
                completedCoursesState.add(courseCode);
                plannedCoursesState.delete(courseCode); // 이수 과목은 계획 상태에서 해제
            } else {
                completedCoursesState.delete(courseCode);
            }
            // 카드 UI 즉시 업데이트
            card.classList.remove('planned-course');
            checkPrerequisitesAndWarn(courseCode, checkbox.checked);
            calculateAndRender();
        }, 0);
    });

    // 검색창에 글자 입력하면 목록 필터링
    document.getElementById('course-search').addEventListener('input', (e) => {
        const searchTerm = e.target.value.toLowerCase(); // 소문자로 변환
        const filtered = Array.from(groupedCourses.values()).filter(course =>
            course.course_name.toLowerCase().includes(searchTerm) ||
            course.course_code.toLowerCase().includes(searchTerm)
        );
        renderCourses(filtered); // 수정된 renderCourses는 이제 상태를 잃지 않음
    });

    // 초기화
    document.getElementById('reset-btn').addEventListener('click', () => {
        // 중앙 상태를 초기화하고 다시 렌더링
        completedCoursesState.clear();
        plannedCoursesState.clear();
        document.getElementById('major-select').value = '';
        renderCourses(Array.from(groupedCourses.values())); // 전체 목록 다시 그리기
        calculateAndRender();
    });

    // 남은 요건 링크 누르면 과목 필터링
    document.getElementById('result-area').addEventListener('click', handleRecommendationClick);

    // 실라버스, 추천과목 모달 창 닫기
    ['pdf-modal', 'recommend-modal'].forEach(modalId => {
        const modal = document.getElementById(modalId);
        modal.querySelector('[id$="-close-btn"]').addEventListener('click', () => closeModal(modalId));
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal(modalId);
        });
    });
}

// 선이수 과목 미이수 경고: 이수 목록을 가져옴
function checkPrerequisitesAndWarn(courseCode, isChecking) {
    if (!isChecking) return; // 체크 해제는 경고x

    // 이수 과목 목록을 중앙 상태에서 가져옴
    const completedCodes = Array.from(completedCoursesState);

    // 선이수 요건 충족x
    if (!checkPrerequisites(courseCode, completedCodes)) {
        const card = document.getElementById(`course-${courseCode}`).closest('.course-card');
        if (card) {
            card.style.transition = 'border-color 0.2s ease-in-out';
            card.style.borderColor = '#ff0000ff'; // 경고 표시 색깔
            setTimeout(() => { card.style.borderColor = ''; }, 5000); // 경고 표시 시간
        }
    }
}


// 실라버스 pdf 모달 열기
function openPdfModal(courseCode) {
    const modal = document.getElementById('pdf-modal');
    modal.querySelector('#modal-title').textContent = `${courseMap.get(courseCode)?.course_name || courseCode} 강의계획서`;
    modal.querySelector('#pdf-iframe').src = `./syllabus/${courseCode}.pdf`;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

// 추천과목 모달 열기
function showRecommendModal(title, courses) {
    const modal = document.getElementById('recommend-modal');
    modal.querySelector('#recommend-modal-title').textContent = title;
    const contentDiv = modal.querySelector('#recommend-modal-content');
    contentDiv.innerHTML = courses.map(course => `
        <div class="p-3 mb-2 border rounded-md bg-gray-50">
            <p class="font-semibold">${course.course_name}</p>
            <p class="text-sm text-gray-600">${course.course_code} | ${course.credits.split('/')[2]}학점</p>
        </div>
    `).join('');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    const iframe = modal.querySelector('iframe');
    if (iframe) iframe.src = 'about:blank';
}

// UI 렌더링 함수
function populateMajors() {
    const majorSelect = document.getElementById('major-select');
    Object.keys(majorsData).filter(m => m !== "GIST 기초과정").forEach(majorName => {
        majorSelect.add(new Option(majorName, majorName));
    });
}


function renderCourses(coursesToRender) {
    const courseListDiv = document.getElementById('course-list');

    // DOM을 비우기 전에 상태를 저장하는 로직 제거

    courseListDiv.innerHTML = ''; // 목록 비우기
    if (coursesToRender.length === 0) {
        courseListDiv.innerHTML = `<p class="text-center text-gray-500">검색 결과가 없습니다:(</p>`;
        return;
    }

    const coursesByDept = coursesToRender.reduce((acc, course) => {
        (acc[course.department] = acc[course.department] || []).push(course);
        return acc;
    }, {});

    for (const dept in coursesByDept) {
        const deptContainer = document.createElement('div');
        deptContainer.className = 'mb-4';
        deptContainer.innerHTML = `<h3 class="text-md font-semibold text-gray-600 mb-2 sticky top-0 bg-gray-50 py-1">${dept}</h3>`;

        coursesByDept[dept].forEach(course => {
            const courseId = `course-${course.course_code}`;
            const label = document.createElement('label');
            const creditsText = course.credits.split('/')[2] || '0';

            // 중앙 상태 변수에서 상태를 가져와 복원
            const isChecked = completedCoursesState.has(course.course_code) ? 'checked' : '';
            const isPlanned = plannedCoursesState.has(course.course_code) ? 'planned-course' : '';

            label.className = `course-card block bg-white p-3 rounded-md border mb-2 cursor-pointer hover:border-indigo-400 ${isPlanned}`;
            label.htmlFor = courseId;

            const prereqText = (course.prerequisites && course.prerequisites.length > 0) ? course.prerequisites.map(req => Array.isArray(req) ? `(${req.map(c => courseMap.get(c)?.course_name || c).join(' 또는 ')})` : (courseMap.get(req)?.course_name || req)).join(' 그리고 ') : '';
            const prerequisitesHtml = prereqText ? `<span title="선이수 과목: ${prereqText}" class="ml-2 text-xs font-semibold bg-red-100 text-red-800 px-2 py-0.5 rounded-full">선이수</span>` : '';

            let categoryText = '';
            if (course.hs_category) {
                const colors = { HUS: 'text-sky-600', PPE: 'text-emerald-600', GSC: 'text-slate-600' };
                categoryText = ` | <span class="font-semibold ${colors[course.hs_category] || ''}">${course.hs_category}</span>`;
            }

            label.innerHTML = `
                <div class="flex items-center">
                    <input type="checkbox" id="${courseId}" data-course-code="${course.course_code}" data-credits="${creditsText}" class="completed-checkbox h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 mr-3" ${isChecked}>
                    <div class="flex-grow">
                        <p class="font-medium text-gray-900">${course.course_name}${prerequisitesHtml}</p>
                        <p class="text-sm text-gray-500">${course.course_code} | ${creditsText}학점 | 분반: ${course.sections.join(', ')}${categoryText}</p>
                    </div>
                    <button type="button" class="plan-btn text-xs bg-yellow-200 text-yellow-800 font-semibold py-1 px-2 rounded-lg hover:bg-yellow-300 transition-colors ml-2">계획</button>
                    <button type="button" class="syllabus-btn text-sm bg-gray-200 text-gray-700 font-semibold py-1 px-3 rounded-lg hover:bg-gray-300 transition-colors ml-2">계획서</button>
                </div>`;
            deptContainer.appendChild(label);
        });
        courseListDiv.appendChild(deptContainer);
    }
}


function calculateAndRender() {
    const majorName = document.getElementById('major-select').value;
    updateUrlState();

    // 중앙 상태에서 이수 과목 정보 수집
    const completedCourses = Array.from(completedCoursesState).map(code => ({
        code: code,
        credits: parseInt(courseMap.get(code)?.credits.split('/')[2] || '0', 10),
        details: courseMap.get(code)
    }));
    // 중앙 상태에서 계획 과목 정보 수집
    const plannedCourses = Array.from(plannedCoursesState).map(code => ({
        code: code,
        credits: parseInt(courseMap.get(code)?.credits.split('/')[2] || '0', 10),
        details: courseMap.get(code)
    }));

    if (!majorName) {
        document.getElementById('result-area').innerHTML = `<p class="text-center text-gray-500 p-4 bg-gray-100 rounded-lg">먼저 전공을 선택하고 이수한 과목에 체크해주세요.</p>`;
        document.getElementById('credit-summary').innerHTML = '';
        return;
    }

    const allSelectedCourses = [...completedCourses, ...plannedCourses];

    renderCreditSummary(majorName, completedCourses, plannedCourses);
    const foundationResults = checkFoundationRequirements(allSelectedCourses);
    const majorResults = checkMajorRequirements(majorName, allSelectedCourses);
    const completedMajorCredits = completedCourses.filter(c => c.details?.department === majorName).reduce((sum, c) => sum + c.credits, 0);
    renderResults(majorName, foundationResults, majorResults, completedMajorCredits);
}

// 과목 이수 여부 확인
function isCourseCompleted(requiredCode, completedCodes) {
    return completedCodes.includes(requiredCode);
}

function checkFoundationRequirements(selectedCourses) {
    const selectedCodes = selectedCourses.map(c => c.code);
    const foundationRules = majorsData["GIST 기초과정"].rules;
    const results = {};

    for (const ruleName in foundationRules) {
        const rule = foundationRules[ruleName];
        let satisfied = false, details = "", remaining = [], completedCount = 0, totalCount = 1, progress = 0;
        // major.json 과목 type에 따라 처리
        switch (rule.type) {
            case 'mandatory': // Case 1) 지정된 모든 과목 이수 필수
                completedCount = rule.courses.filter(c => isCourseCompleted(c, selectedCodes)).length;
                remaining = rule.courses.filter(c => !isCourseCompleted(c, selectedCodes)).map(code => ({ type: 'course', value: code }));
                satisfied = remaining.length === 0;
                totalCount = rule.courses.length;
                details = `이수 ${completedCount} / ${totalCount}`;
                progress = (completedCount / totalCount) * 100;
                break;
            case 'chooseXOf': // Case 2) 지정된 개수 그룹 만족 필수
                completedCount = 0;
                rule.courses.forEach(group => {
                    const courseList = Array.isArray(group) ? group : [group];
                    if (courseList.some(c => isCourseCompleted(c, selectedCodes))) completedCount++;
                });
                satisfied = completedCount >= rule.count;
                totalCount = rule.count;
                details = `완료 ${completedCount} / ${totalCount} 그룹`;
                if (!satisfied) remaining.push({type: 'text', value: `${totalCount - completedCount}개 그룹 추가 이수 필요`});
                progress = (completedCount / totalCount) * 100;
                break;
            case 'conditional': // Case 3) 특정 과목 이수 시 연계과목 필수
                 remaining = [];
                 for(const prereq in rule.pairs) {
                     const linked = rule.pairs[prereq];
                     if(isCourseCompleted(prereq, selectedCodes) && !isCourseCompleted(linked, selectedCodes)) remaining.push({type: 'course', value: linked});
                 }
                 satisfied = remaining.length === 0;
                 details = satisfied ? `모든 연계과목 이수` : `${remaining.length}개 연계과목 미이수`;
                 progress = satisfied ? 100 : 0;
                 break;
            case 'waiver': // Case 4) 특정 과목 이수 시 면제
                if (isCourseCompleted(rule.waivedBy, selectedCodes)) {
                    satisfied = true;
                    details = `'${courseMap.get(rule.waivedBy)?.course_name}' 이수로 면제`;
                } else if (isCourseCompleted(rule.course, selectedCodes)) {
                    satisfied = true;
                    details = "필수 SW 과목 이수";
                } else {
                    satisfied = false;
                    details = "미이수";
                    remaining.push({type: 'course', value: rule.course});
                }
                progress = satisfied ? 100 : 0;
                break;
            case 'artsAndPE': // Case 5) 예체능 과목 이수 조건
                const artsCompleted = selectedCourses.filter(c => c.details?.sub_category === '예술').length;
                const peCompleted = selectedCourses.filter(c => c.details?.sub_category === '체육').length;
                satisfied = artsCompleted >= rule.arts_count && peCompleted >= rule.pe_count;
                details = `예술 ${artsCompleted}/${rule.arts_count}, 체육 ${peCompleted}/${rule.pe_count}`;
                if (artsCompleted < rule.arts_count) remaining.push({type: 'arts', value: rule.arts_count - artsCompleted});
                if (peCompleted < rule.pe_count) remaining.push({type: 'pe', value: rule.pe_count - peCompleted});
                progress = Math.min(100, (artsCompleted / rule.arts_count) * 50 + (peCompleted / rule.pe_count) * 50);
                break;
            case 'credit': // Case 6) 항상 일정 과목 이상 필수
                const creditCourses = rule.prefix ? selectedCourses.filter(c => c.code.startsWith(rule.prefix)) : selectedCourses;
                completedCount = creditCourses.reduce((sum, c) => sum + c.credits, 0);
                satisfied = completedCount >= rule.credits;
                totalCount = rule.credits;
                details = `이수 ${completedCount} / ${totalCount} 학점`;
                if (!satisfied) remaining.push({type: 'credit', value: `${totalCount - completedCount}학점 추가 이수 필요`, rule: ruleName});
                progress = (completedCount / totalCount) * 100;
                break;
            case 'hsCategoryCredit': // Case 7) 교양 카테고리 별 학점 필수 요건
                const creditsByCategory = { HUS: 0, PPE: 0, GSC: 0 };
                selectedCourses.forEach(c => {
                    if (creditsByCategory.hasOwnProperty(c.details?.hs_category)) creditsByCategory[c.details.hs_category] += c.credits;
                });
                const { HUS: husCompleted, PPE: ppeCompleted, GSC: gscCompleted } = creditsByCategory;
                const totalCompleted = husCompleted + ppeCompleted + gscCompleted;
                const { HUS: husRequired, PPE: ppeRequired } = rule.categories;
                const totalRequired = rule.total_credits;
                satisfied = husCompleted >= husRequired && ppeCompleted >= ppeRequired && totalCompleted >= totalRequired;
                details = `총 ${totalCompleted}/${totalRequired}, HUS ${husCompleted}/${husRequired}, PPE ${ppeCompleted}/${ppeRequired}`;
                if (totalCompleted < totalRequired) remaining.push({type: 'hs_total', value: totalRequired - totalCompleted});
                if (husCompleted < husRequired) remaining.push({type: 'hs_hus', value: husRequired - husCompleted});
                if (ppeCompleted < ppeRequired) remaining.push({type: 'hs_ppe', value: ppeRequired - ppeCompleted});
                progress = satisfied ? 100 : (Math.min(1, totalCompleted/totalRequired) + Math.min(1, husCompleted/husRequired) + Math.min(1, ppeCompleted/ppeRequired)) / 3 * 100;
                break;
        }
        results[ruleName] = { satisfied, details, remaining, note: rule.note, progress: Math.min(100, progress) };
    }
    return results;
}
// 전공 졸업 요건 확인
function checkMajorRequirements(majorName, selectedCourses) {
    const majorInfo = majorsData[majorName];
    if (!majorInfo) return {};
    const selectedCodes = selectedCourses.map(c => c.code);

    const completedRequired = majorInfo.required.filter(code => isCourseCompleted(code, selectedCodes));
    const remainingRequired = majorInfo.required.filter(code => !isCourseCompleted(code, selectedCodes));
    const totalSelectedMajorCredits = selectedCourses.filter(c => c.details?.department === majorName).reduce((sum, c) => sum + c.credits, 0);

    return {
        completedRequired,
        remainingRequired: remainingRequired.map(code => ({ type: 'course', value: code })),
        requiredCount: majorInfo.required.length,
        totalSelectedMajorCredits,
        remainingMajorCredits: Math.max(0, majorInfo.major_credits_required - totalSelectedMajorCredits),
        majorCreditsRequired: majorInfo.major_credits_required
    };
}
// 계산된 졸업 요건 표시
function renderResults(majorName, foundationResults, majorResults, completedMajorCredits) {
    const resultArea = document.getElementById('result-area');
    resultArea.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'result-card space-y-4';
    // 각 규칙 별 결과 HTML로 만듦
    const renderRule = (ruleName, result) => {
        const statusIcon = result.satisfied ? '✅' : '🚨';
        const detailsOpen = result.satisfied ? '' : 'open'; // 충족 못한 과목은 펼쳐서 보여줌
        return `
            <details ${detailsOpen} class="mb-3 pb-3 border-b border-gray-200 last:border-b-0">
                <summary class="font-semibold cursor-pointer">${statusIcon} ${ruleName} <span class="text-sm font-normal text-gray-600">(${result.details})</span></summary>
                <div class="progress-bar mt-2 h-2"><div class="progress" style="width: ${result.progress}%;"></div></div>
                <p class="text-xs text-gray-500 italic mt-2">"${result.note}"</p>
                ${result.remaining.length > 0 ? renderCourseList('남은 요건', result.remaining) : ''}
            </details>`;
    };
    // 기초 결과 HTML 생성
    let foundationHtml = `<details open class="p-4 bg-gray-100 rounded-lg"><summary class="font-semibold mb-3 text-lg cursor-pointer">GIST 기초과정 요건</summary><div class="mt-4">`;
    for (const ruleName in foundationResults) {
        foundationHtml += renderRule(ruleName, foundationResults[ruleName]);
    }
    foundationHtml += '</div></details>';
    // 전공 결과 HTML 생성
    const majorReqProgress = (majorResults.completedRequired.length / majorResults.requiredCount) * 100 || 0;
    const majorCreditProgress = (majorResults.totalSelectedMajorCredits / majorResults.majorCreditsRequired) * 100 || 0;

    let majorHtml = `<details open class="p-4 bg-gray-100 rounded-lg mt-4"><summary class="font-semibold mb-3 text-lg cursor-pointer">${majorName} 전공 요건</summary><div class="mt-4">
        <details open class="mb-3 pb-3 border-b border-gray-200">
            <summary class="font-semibold cursor-pointer">${majorReqProgress >= 100 ? '✅' : '🚨'} 전공 필수 (${majorResults.completedRequired.length}/${majorResults.requiredCount})</summary>
            <div class="progress-bar mt-2 h-2"><div class="progress" style="width: ${majorReqProgress}%;"></div></div>
            ${renderCourseList('남은 필수 과목', majorResults.remainingRequired)}
        </details>
        <details open>
            <summary class="font-semibold cursor-pointer">${majorCreditProgress >= 100 ? '✅' : '🚨'} 전공 학점 (${majorResults.totalSelectedMajorCredits}/${majorResults.majorCreditsRequired})</summary>
            <div class="progress-bar mt-2 h-2"><div class="progress" style="width: ${majorCreditProgress}%;"></div></div>
            <p class="text-sm mt-2 ${majorResults.remainingMajorCredits > 0 ? 'text-red-600' : 'text-green-600'}">
                ${majorResults.remainingMajorCredits > 0 ? `앞으로 ${majorResults.remainingMajorCredits}학점 더 이수해야 합니다. ` : '전공학점 요건을 모두 채웠습니다!'}
                <span class="text-gray-500">(실제 이수: ${completedMajorCredits}학점)</span>
            </p>
        </details>
    </div></details>`;

    card.innerHTML = foundationHtml + majorHtml;
    resultArea.appendChild(card);
}
// 미충족 요소 목록을 HTML 리스트로 반환
function renderCourseList(title, items) {
    if (!items || items.length === 0) return '';
    const listItems = items.map(item => {
        let text = '';
        switch (item.type) {
            case 'course': const c = courseMap.get(item.value); text = c ? `${c.course_name} (${c.course_code})` : `${item.value} (정보 없음)`; break;
            case 'arts': text = `예술 ${item.value}과목 필요`; break;
            case 'pe': text = `체육 ${item.value}과목 필요`; break;
            case 'hs_total': text = `교양 총 학점 ${item.value}점 부족`; break;
            case 'hs_hus': text = `HUS ${item.value}학점 부족`; break;
            case 'hs_ppe': text = `PPE ${item.value}학점 부족`; break;
            default: text = item.value; break;
        }
        return `<li class="text-sm text-gray-600"><span class="recommend-link" data-rec-type="${item.type}" data-rec-value="${item.value}" data-rec-rule="${item.rule || ''}">${text}</span></li>`;
    }).join('');

    return `<div class="mt-2"><p class="text-sm font-medium text-gray-700">${title}</p><ul class="list-disc list-inside mt-1">${listItems}</ul></div>`;
}
// 선이수 요건 확인 함수
function checkPrerequisites(courseCode, completedCodes) {
    const course = courseMap.get(courseCode);
    if (!course || !course.prerequisites || course.prerequisites.length === 0) return true;
    return course.prerequisites.every(req => Array.isArray(req) ? req.some(c => completedCodes.includes(c)) : completedCodes.includes(req));
}

// 이수, 계획 학점 계산 + 렌더링
function renderCreditSummary(majorName, completed, planned) {
    const summaryDiv = document.getElementById('credit-summary');
    const calc = (courses) => {
        let total = 0, major = 0, hs = 0;
        courses.forEach(c => {
            total += c.credits;
            if (c.details.department === majorName) major += c.credits;
            if (c.details.hs_category) hs += c.credits;
        });
        return { total, major, hs };
    };
    const completedCredits = calc(completed);
    const plannedCredits = calc(planned);
    summaryDiv.innerHTML = `
        <div class="p-4 bg-indigo-50 border border-indigo-200 rounded-lg">
            <h3 class="font-bold text-indigo-800 mb-2">학점 요약</h3>
            <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <span class="text-gray-600">총 학점:</span>
                <span class="font-semibold text-gray-900">${completedCredits.total} <span class="text-yellow-600 font-normal">(+${plannedCredits.total} 예정)</span></span>
                <span class="text-gray-600">전공 학점:</span>
                <span class="font-semibold text-gray-900">${completedCredits.major} <span class="text-yellow-600 font-normal">(+${plannedCredits.major} 예정)</span></span>
                <span class="text-gray-600">교양(HS) 학점:</span>
                <span class="font-semibold text-gray-900">${completedCredits.hs} <span class="text-yellow-600 font-normal">(+${plannedCredits.hs} 예정)</span></span>
            </div>
        </div>`;
}

function updateUrlState() {
    const params = new URLSearchParams();
    const major = document.getElementById('major-select').value;
    if (major) params.set('major', major);

    const completed = Array.from(completedCoursesState);
    if (completed.length > 0) params.set('completed', completed.join(','));

    const planned = Array.from(plannedCoursesState);
    if (planned.length > 0) params.set('planned', planned.join(','));

    const newUrl = `?${params.toString()}`;
    if (window.location.search !== newUrl) {
        history.replaceState(null, '', newUrl);
    }
}


function applyStateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const major = params.get('major');
    const completed = params.get('completed')?.split(',') || [];
    const planned = params.get('planned')?.split(',') || [];

    if (major) {
        document.getElementById('major-select').value = major;
    }
    completedCoursesState = new Set(completed);
    plannedCoursesState = new Set(planned);
}

// 남은 요건 클릭 시 추천과목 모달 창으로 보여줌
function handleRecommendationClick(e) {
    const target = e.target.closest('.recommend-link');
    if (!target) return;

    const type = target.dataset.recType;
    const value = target.dataset.recValue;
    const ruleName = target.dataset.recRule;
    let title = "추천 과목", recommended = [];

    switch(type) {
        case 'course': recommended = [courseMap.get(value)].filter(Boolean); break;
        case 'arts': title = "예술 과목"; recommended = allCourses.filter(c => c.sub_category === '예술'); break;
        case 'pe': title = "체육 과목"; recommended = allCourses.filter(c => c.sub_category === '체육'); break;
        case 'hs_hus': title = "HUS 교양 과목"; recommended = allCourses.filter(c => c.hs_category === 'HUS'); break;
        case 'hs_ppe': title = "PPE 교양 과목"; recommended = allCourses.filter(c => c.hs_category === 'PPE'); break;
        case 'hs_total': title = "전체 교양(HS) 과목"; recommended = allCourses.filter(c => c.hs_category); break;
        case 'credit':
            const rule = majorsData["GIST 기초과정"].rules[ruleName];
            if (rule?.prefix) {
                title = `${ruleName} 해당 과목`;
                recommended = allCourses.filter(c => c.course_code.startsWith(rule.prefix));
            }
            break;
    }
    if (recommended.length > 0) {
        const uniqueRecommended = Array.from(new Map(recommended.map(item => [item.course_code, item])).values());
        showRecommendModal(title, uniqueRecommended);
    }
}